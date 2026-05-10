import { beforeAll, describe, expect, mock, test } from "bun:test";
import {
	type AppEnv,
	invoices,
	type PaddleProcessorConfig,
	ProcessorType,
	subscriptions as subscriptionsTable,
} from "@autumn/shared";
import { paddleSign } from "@tests/helpers/paddleSign";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { eq } from "drizzle-orm";

// Fixed identifiers used by the mocked Paddle SDK + asserted in tests
const FIXED_PADDLE_CUSTOMER_ID = "ctm_01h0000000000000000000000";
const FIXED_PADDLE_TRANSACTION_ID = "txn_01h0000000000000000000000";
const FIXED_PADDLE_SUBSCRIPTION_ID = "sub_01h0000000000000000000000";
const FIXED_PADDLE_PRICE_ID = "pri_01h0000000000000000000001";
const FIXED_CHECKOUT_URL = "https://sandbox-checkout.paddle.com/c/abc123";

const TEST_LIVE_API_KEY = "pdl_apikey_test_dummy_live_value";
const TEST_SANDBOX_API_KEY = "pdl_apikey_test_dummy_sandbox_value";
const TEST_LIVE_WEBHOOK_SECRET = "pdl_ntfset_test_dummy_live_secret";
const TEST_SANDBOX_WEBHOOK_SECRET = "pdl_ntfset_test_dummy_sandbox_secret";

mock.module("@/external/paddle/paddleClient", () => {
	const transactionsCreate = mock(
		async (params: {
			customerId?: string;
			items: Array<{ priceId: string; quantity: number }>;
		}) => ({
			id: FIXED_PADDLE_TRANSACTION_ID,
			status: "draft",
			customerId: params.customerId ?? FIXED_PADDLE_CUSTOMER_ID,
			items: params.items,
			checkout: { url: FIXED_CHECKOUT_URL },
		}),
	);
	const customersCreate = mock(
		async (params: { email: string; name?: string | null }) => ({
			id: FIXED_PADDLE_CUSTOMER_ID,
			email: params.email,
			name: params.name ?? null,
		}),
	);
	return {
		createPaddleClient: () => ({
			transactions: { create: transactionsCreate },
			customers: {
				list: () => ({
					next: async () => ({ value: undefined, done: true }),
				}),
				create: customersCreate,
				get: async (id: string) => ({ id, email: "", name: null }),
			},
		}),
		getPaddleWebhookSecret: ({ env }: { env: AppEnv }) =>
			env === "live" ? TEST_LIVE_WEBHOOK_SECRET : TEST_SANDBOX_WEBHOOK_SECRET,
	};
});

const customerId = "paddle-e2e-flow";

const messagesItem = items.monthlyMessages({ includedUsage: 100 });
const proProductWithPaddlePrice = products.base({
	id: "pro",
	items: [messagesItem],
});

describe("paddle/e2e: full attach -> webhook -> active flow", () => {
	let ctxRef: Awaited<ReturnType<typeof initScenario>>["ctx"];
	let autumnV1Ref: Awaited<ReturnType<typeof initScenario>>["autumnV1"];

	beforeAll(async () => {
		const { ctx, autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({
					type: ProcessorType.Paddle,
					paddleConfig: {
						api_key: TEST_LIVE_API_KEY,
						sandbox_api_key: TEST_SANDBOX_API_KEY,
						webhook_secret: TEST_LIVE_WEBHOOK_SECRET,
						sandbox_webhook_secret: TEST_SANDBOX_WEBHOOK_SECRET,
					},
				}),
				s.products({ list: [proProductWithPaddlePrice] }),
				s.customer({}),
			],
			actions: [],
		});
		ctxRef = ctx;
		autumnV1Ref = autumnV1;
	});

	const WEBHOOK_BASE_URL =
		process.env.AUTUMN_TEST_BASE_URL ?? "http://localhost:8080";

	const postPaddleWebhook = async ({
		body,
		notificationId,
	}: {
		body: Record<string, unknown>;
		notificationId: string;
	}): Promise<Response> => {
		const paddleConfig = ctxRef.org.paddle_config as PaddleProcessorConfig;
		const secret =
			(paddleConfig.sandbox_webhook_secret ?? paddleConfig.webhook_secret) || "";
		if (!secret) {
			throw new Error("Paddle webhook secret not set on test org");
		}

		const fullBody = {
			notification_id: notificationId,
			...body,
		};
		const rawBody = JSON.stringify(fullBody);
		const signature = paddleSign({ body: rawBody, secret });

		const env: AppEnv = ctxRef.env;
		return fetch(
			`${WEBHOOK_BASE_URL}/webhooks/paddle/${ctxRef.org.id}/${env}`,
			{
				method: "POST",
				body: rawBody,
				headers: {
					"Content-Type": "application/json",
					"Paddle-Signature": signature,
				},
			},
		);
	};

	test("attach returns Paddle checkout URL", async () => {
		const result = await autumnV1Ref.attach({
			customer_id: customerId,
			product_id: `pro_${customerId}`,
		});

		expect((result as { payment_url?: string }).payment_url).toBe(
			FIXED_CHECKOUT_URL,
		);
	});

	test("subscription.created activates customer_product", async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const periodStart = new Date(nowSec * 1000).toISOString();
		const periodEnd = new Date(
			(nowSec + 30 * 86400) * 1000,
		).toISOString();

		const response = await postPaddleWebhook({
			notificationId: "ntf_01_e2e_sub_created",
			body: {
				event_id: "evt_01_e2e_sub_created",
				event_type: "subscription.created",
				occurred_at: periodStart,
				data: {
					id: FIXED_PADDLE_SUBSCRIPTION_ID,
					status: "active",
					customer_id: FIXED_PADDLE_CUSTOMER_ID,
					transaction_id: FIXED_PADDLE_TRANSACTION_ID,
					started_at: periodStart,
					current_billing_period: {
						starts_at: periodStart,
						ends_at: periodEnd,
					},
					items: [
						{
							price: { id: FIXED_PADDLE_PRICE_ID },
							quantity: 1,
							status: "active",
						},
					],
				},
			},
		});

		expect(response.status).toBe(200);

		const customer = await autumnV1Ref.customers.get(customerId);
		const cusProduct = (customer.products ?? []).find(
			(p) => p.id === `pro_${customerId}`,
		);
		expect(cusProduct).toBeDefined();
		expect(cusProduct?.status).toBe("active");
		expect(
			(cusProduct as unknown as { processor?: { id?: string } }).processor?.id,
		).toBe(FIXED_PADDLE_SUBSCRIPTION_ID);
	});

	test("transaction.completed creates invoice", async () => {
		const completedAt = new Date().toISOString();
		const response = await postPaddleWebhook({
			notificationId: "ntf_01_e2e_tx_completed",
			body: {
				event_id: "evt_01_e2e_tx_completed",
				event_type: "transaction.completed",
				occurred_at: completedAt,
				data: {
					id: FIXED_PADDLE_TRANSACTION_ID,
					status: "completed",
					customer_id: FIXED_PADDLE_CUSTOMER_ID,
					subscription_id: FIXED_PADDLE_SUBSCRIPTION_ID,
					billed_at: completedAt,
					currency_code: "USD",
					details: {
						totals: {
							total: "1000",
							grand_total: "1000",
							currency_code: "USD",
						},
					},
					items: [{ price: { id: FIXED_PADDLE_PRICE_ID }, quantity: 1 }],
				},
			},
		});

		expect(response.status).toBe(200);

		const rows = await ctxRef.db
			.select()
			.from(invoices)
			.where(eq(invoices.provider_id, FIXED_PADDLE_TRANSACTION_ID));

		expect(rows.length).toBe(1);
		expect(rows[0].processor_type).toBe("paddle");
	});

	test("re-delivered subscription.created is idempotent", async () => {
		// Snapshot DB state.
		const invoicesBefore = await ctxRef.db
			.select()
			.from(invoices)
			.where(eq(invoices.provider_id, FIXED_PADDLE_TRANSACTION_ID));
		const subsBefore = await ctxRef.db
			.select()
			.from(subscriptionsTable)
			.where(
				eq(subscriptionsTable.provider_id, FIXED_PADDLE_SUBSCRIPTION_ID),
			);

		const periodStart = new Date().toISOString();
		const periodEnd = new Date(
			Date.now() + 30 * 86400 * 1000,
		).toISOString();

		const response = await postPaddleWebhook({
			notificationId: "ntf_01_e2e_sub_created",
			body: {
				event_id: "evt_01_e2e_sub_created",
				event_type: "subscription.created",
				occurred_at: periodStart,
				data: {
					id: FIXED_PADDLE_SUBSCRIPTION_ID,
					status: "active",
					customer_id: FIXED_PADDLE_CUSTOMER_ID,
					transaction_id: FIXED_PADDLE_TRANSACTION_ID,
					started_at: periodStart,
					current_billing_period: {
						starts_at: periodStart,
						ends_at: periodEnd,
					},
					items: [
						{
							price: { id: FIXED_PADDLE_PRICE_ID },
							quantity: 1,
							status: "active",
						},
					],
				},
			},
		});

		expect(response.status).toBe(200);

		const invoicesAfter = await ctxRef.db
			.select()
			.from(invoices)
			.where(eq(invoices.provider_id, FIXED_PADDLE_TRANSACTION_ID));
		const subsAfter = await ctxRef.db
			.select()
			.from(subscriptionsTable)
			.where(
				eq(subscriptionsTable.provider_id, FIXED_PADDLE_SUBSCRIPTION_ID),
			);

		// No new rows; existing rows untouched in count.
		expect(invoicesAfter.length).toBe(invoicesBefore.length);
		expect(subsAfter.length).toBe(subsBefore.length);
	});
});

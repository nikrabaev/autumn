import { beforeEach, describe, expect, mock, test } from "bun:test";
import {
	type Customer as AutumnCustomer,
	type FullCustomer,
	ProcessorType,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv.js";

// Spy on fetchPaddleCustomerForBilling — the direct dependency of
// setupPaddleBillingContext. Mocking this layer (rather than the leaf
// findOrCreatePaddleCustomer) keeps this test isolated from
// findOrCreatePaddleCustomer.test.ts when both run in the same bun test process.
type FetchArgs = {
	ctx: AutumnContext;
	fullCustomer: AutumnCustomer;
	paddleClient: unknown;
};
const helperState = {
	calls: [] as FetchArgs[],
	returnValue: { id: "ctm_returned" } as { id: string } | null,
};

mock.module(
	"@/internal/billing/v2/providers/paddle/setup/fetchPaddleCustomerForBilling",
	() => ({
		fetchPaddleCustomerForBilling: async (args: FetchArgs) => {
			helperState.calls.push(args);
			return helperState.returnValue;
		},
	}),
);

mock.module(
	"@/internal/billing/v2/providers/paddle/setup/fetchPaddleSubscriptionForBilling",
	() => ({
		fetchPaddleSubscriptionForBilling: async () => null,
	}),
);

// Inject a stub Paddle client directly via the new optional parameter on
// setupPaddleBillingContext, avoiding mock.module on @/external/paddle/paddleClient
// (which globally replaces getPaddleWebhookSecret and breaks signature.test.ts
// when run in the same suite).
const fakePaddleClient = { customers: {}, subscriptions: {} } as never;

const importSetup = async () => {
	const mod = await import(
		"@/internal/billing/v2/providers/paddle/setup/setupPaddleBillingContext"
	);
	return mod.setupPaddleBillingContext;
};

const makeCtx = (): AutumnContext =>
	({
		org: {
			id: "org_test",
			paddle_config: { api_key: "k", webhook_secret: "s" },
		},
		env: "sandbox",
		logger: {
			info: () => {},
			warn: () => {},
			error: () => {},
			debug: () => {},
		},
	}) as unknown as AutumnContext;

const makeFullCustomer = (
	overrides: Partial<AutumnCustomer> = {},
): FullCustomer =>
	({
		internal_id: "cus_internal_1",
		id: "cus_id_1",
		email: "test@example.com",
		name: "Tester",
		org_id: "org_test",
		env: "sandbox",
		created_at: 0,
		customer_products: [],
		entities: [],
		extra_customer_entitlements: [],
		processor: undefined,
		...overrides,
	}) as unknown as FullCustomer;

beforeEach(() => {
	helperState.calls = [];
	helperState.returnValue = { id: "ctm_returned" };
});

describe("setupPaddleBillingContext", () => {
	test("invokes fetchPaddleCustomerForBilling and surfaces id under paddleCustomer", async () => {
		const setupPaddleBillingContext = await importSetup();
		const ctx = makeCtx();
		const fullCustomer = makeFullCustomer();

		const result = await setupPaddleBillingContext({
			ctx,
			fullCustomer,
			paddleClient: fakePaddleClient,
		});

		expect(helperState.calls).toHaveLength(1);
		expect(helperState.calls[0].fullCustomer).toBe(fullCustomer);
		expect(result._providerType).toBe(ProcessorType.Paddle);
		expect(result.paddleCustomer?.id).toBe("ctm_returned");
	});
});

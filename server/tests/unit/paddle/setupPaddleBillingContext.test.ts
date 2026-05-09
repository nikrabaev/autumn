import { beforeEach, describe, expect, mock, test } from "bun:test";
import {
	type Customer as AutumnCustomer,
	type FullCustomer,
	ProcessorType,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv.js";

// Spies for findOrCreatePaddleCustomer
type FindOrCreateArgs = { ctx: AutumnContext; customer: AutumnCustomer };
const helperState = {
	calls: [] as FindOrCreateArgs[],
	returnValue: { id: "ctm_returned" },
};

mock.module(
	"@/external/paddle/customers/operations/findOrCreatePaddleCustomer",
	() => ({
		findOrCreatePaddleCustomer: async (args: FindOrCreateArgs) => {
			helperState.calls.push(args);
			return helperState.returnValue;
		},
	}),
);

// Stub paddleClient so createPaddleClient doesn't try to talk to the network
mock.module("@/external/paddle/paddleClient", () => ({
	createPaddleClient: () => ({ customers: {}, subscriptions: {} }),
	getPaddleWebhookSecret: () => "fake-secret",
}));

import { setupPaddleBillingContext } from "@/internal/billing/v2/providers/paddle/setup/setupPaddleBillingContext";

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
	test("invokes findOrCreatePaddleCustomer and surfaces id under paddleCustomer", async () => {
		const ctx = makeCtx();
		const fullCustomer = makeFullCustomer();

		const result = await setupPaddleBillingContext({ ctx, fullCustomer });

		expect(helperState.calls).toHaveLength(1);
		expect(helperState.calls[0].customer).toBe(fullCustomer);
		expect(result._providerType).toBe(ProcessorType.Paddle);
		expect(result.paddleCustomer?.id).toBe("ctm_returned");
	});
});

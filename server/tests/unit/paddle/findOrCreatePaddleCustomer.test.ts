import { beforeEach, describe, expect, mock, test } from "bun:test";
import { type Customer as AutumnCustomer, ProcessorType } from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv.js";

// ---- SDK fakes ----
type ListCallArgs = { email?: string[] };
type CreateCallArgs = { email: string; name?: string };

const sdkState = {
	listCalls: [] as ListCallArgs[],
	createCalls: [] as CreateCallArgs[],
	listResults: [] as Array<{ id: string; email: string; name: string | null }>,
	createReturn: {
		id: "ctm_created",
		email: "test@example.com",
		name: "Tester",
	},
};

const fakePaddleClient = {
	customers: {
		list: (params?: ListCallArgs) => {
			sdkState.listCalls.push(params ?? {});
			let yielded = false;
			return {
				async next() {
					if (yielded) return [];
					yielded = true;
					return sdkState.listResults.slice();
				},
				async *[Symbol.asyncIterator]() {
					for (const r of sdkState.listResults) yield r;
				},
				hasMore: false,
				estimatedTotal: sdkState.listResults.length,
			};
		},
		create: async (params: CreateCallArgs) => {
			sdkState.createCalls.push(params);
			return sdkState.createReturn;
		},
	},
};

// ---- CusService fake (records updates) ----
type UpdateCall = { idOrInternalId: string; update: Partial<AutumnCustomer> };
const cusServiceState = {
	updateCalls: [] as UpdateCall[],
};

mock.module("@/internal/customers/CusService.js", () => ({
	CusService: {
		update: async (args: UpdateCall) => {
			cusServiceState.updateCalls.push(args);
			return null;
		},
	},
}));

// Import AFTER CusService mock so the helper picks it up.
import { findOrCreatePaddleCustomer } from "@/external/paddle/customers/operations/findOrCreatePaddleCustomer";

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

const makeAutumnCustomer = (
	overrides: Partial<AutumnCustomer> = {},
): AutumnCustomer =>
	({
		internal_id: "cus_internal_1",
		id: "cus_id_1",
		email: "test@example.com",
		name: "Tester",
		org_id: "org_test",
		env: "sandbox",
		created_at: 0,
		processor: undefined,
		...overrides,
	}) as AutumnCustomer;

beforeEach(() => {
	sdkState.listCalls = [];
	sdkState.createCalls = [];
	sdkState.listResults = [];
	cusServiceState.updateCalls = [];
});

describe("findOrCreatePaddleCustomer", () => {
	test("creates a new Paddle customer when none exists", async () => {
		const ctx = makeCtx();
		const customer = makeAutumnCustomer();

		const result = await findOrCreatePaddleCustomer({
			ctx,
			customer,
			paddleClient: fakePaddleClient as never,
		});

		expect(sdkState.listCalls).toHaveLength(1);
		expect(sdkState.listCalls[0]).toEqual({ email: ["test@example.com"] });
		expect(sdkState.createCalls).toHaveLength(1);
		expect(sdkState.createCalls[0]).toEqual({
			email: "test@example.com",
			name: "Tester",
		});
		expect(result.id).toBe("ctm_created");
		expect(cusServiceState.updateCalls).toHaveLength(1);
		expect(cusServiceState.updateCalls[0].update.processor).toEqual({
			id: "ctm_created",
			type: ProcessorType.Paddle,
		});
		expect(customer.processor).toEqual({
			id: "ctm_created",
			type: ProcessorType.Paddle,
		});
	});

	test("reuses existing Paddle customer when found by email", async () => {
		const ctx = makeCtx();
		const customer = makeAutumnCustomer();
		sdkState.listResults = [
			{ id: "ctm_existing", email: "test@example.com", name: "Tester" },
		];

		const result = await findOrCreatePaddleCustomer({
			ctx,
			customer,
			paddleClient: fakePaddleClient as never,
		});

		expect(sdkState.listCalls).toHaveLength(1);
		expect(sdkState.createCalls).toHaveLength(0);
		expect(result.id).toBe("ctm_existing");
		expect(cusServiceState.updateCalls).toHaveLength(1);
		expect(cusServiceState.updateCalls[0].update.processor).toEqual({
			id: "ctm_existing",
			type: ProcessorType.Paddle,
		});
	});

	test("short-circuits when processor.paddle ID already exists", async () => {
		const ctx = makeCtx();
		const customer = makeAutumnCustomer({
			processor: { id: "ctm_already", type: ProcessorType.Paddle },
		});

		const result = await findOrCreatePaddleCustomer({
			ctx,
			customer,
			paddleClient: fakePaddleClient as never,
		});

		expect(sdkState.listCalls).toHaveLength(0);
		expect(sdkState.createCalls).toHaveLength(0);
		expect(cusServiceState.updateCalls).toHaveLength(0);
		expect(result.id).toBe("ctm_already");
	});

	test("treats stripe-typed processor as 'no paddle ID' and creates one", async () => {
		const ctx = makeCtx();
		const customer = makeAutumnCustomer({
			processor: { id: "cus_stripe_xyz", type: ProcessorType.Stripe },
		});

		const result = await findOrCreatePaddleCustomer({
			ctx,
			customer,
			paddleClient: fakePaddleClient as never,
		});

		expect(sdkState.listCalls).toHaveLength(1);
		expect(sdkState.createCalls).toHaveLength(1);
		expect(result.id).toBe("ctm_created");
		expect(customer.processor).toEqual({
			id: "ctm_created",
			type: ProcessorType.Paddle,
		});
	});

	test("throws when autumn customer has no email", async () => {
		const ctx = makeCtx();
		const customer = makeAutumnCustomer({ email: null });

		await expect(findOrCreatePaddleCustomer({ ctx, customer })).rejects.toThrow(
			/email/i,
		);
		expect(sdkState.listCalls).toHaveLength(0);
		expect(sdkState.createCalls).toHaveLength(0);
	});
});

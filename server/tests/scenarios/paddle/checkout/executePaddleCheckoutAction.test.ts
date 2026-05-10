import { describe, expect, mock, test } from "bun:test";
import { type PaddleCheckoutAction, ProcessorType } from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import { executePaddleCheckoutAction } from "@/internal/billing/v2/providers/paddle/execute/executePaddleCheckoutAction";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

const makeCtx = () =>
	({
		logger: {
			info: () => undefined,
			warn: () => undefined,
			error: () => undefined,
			debug: () => undefined,
		},
	}) as unknown as AutumnContext;

const makePaddleClientStub = ({
	createImpl,
}: {
	createImpl: (...args: unknown[]) => Promise<unknown>;
}): Paddle => {
	const create = mock(createImpl);
	return {
		transactions: { create },
	} as unknown as Paddle;
};

const action: PaddleCheckoutAction = {
	type: "checkout",
	customerId: "ctm_paddle_001",
	items: [{ priceId: "pri_pro_monthly", quantity: 1 }],
	collectionMode: "automatic",
	returnUrl: "https://example.com/return",
};

describe("executePaddleCheckoutAction", () => {
	test("calls paddle.transactions.create exactly once with expected payload", async () => {
		const createImpl = mock(async () => ({
			id: "txn_001",
			checkout: { url: "https://sandbox-checkout.paddle.com/abc" },
		}));
		const paddleClient = {
			transactions: { create: createImpl },
		} as unknown as Paddle;

		await executePaddleCheckoutAction({
			ctx: makeCtx(),
			paddleClient,
			checkoutAction: action,
		});

		expect(createImpl).toHaveBeenCalledTimes(1);
		expect(createImpl).toHaveBeenCalledWith({
			customerId: "ctm_paddle_001",
			items: [{ priceId: "pri_pro_monthly", quantity: 1 }],
			collectionMode: "automatic",
			checkout: { url: "https://example.com/return" },
		});
	});

	test("returns checkoutUrl from the SDK transaction", async () => {
		const paddleClient = makePaddleClientStub({
			createImpl: async () => ({
				id: "txn_001",
				checkout: { url: "https://sandbox-checkout.paddle.com/abc" },
			}),
		});

		const result = await executePaddleCheckoutAction({
			ctx: makeCtx(),
			paddleClient,
			checkoutAction: action,
		});

		expect(result.checkoutUrl).toBe(
			"https://sandbox-checkout.paddle.com/abc",
		);
		expect(result.providerInvoiceId).toBe("txn_001");
		expect(result.deferred).toBe(true);
		expect(result._providerType).toBe(ProcessorType.Paddle);
	});

	test("omits checkout.url from payload when returnUrl is undefined", async () => {
		const createImpl = mock(async () => ({
			id: "txn_002",
			checkout: { url: "https://sandbox-checkout.paddle.com/xyz" },
		}));
		const paddleClient = {
			transactions: { create: createImpl },
		} as unknown as Paddle;

		await executePaddleCheckoutAction({
			ctx: makeCtx(),
			paddleClient,
			checkoutAction: { ...action, returnUrl: undefined },
		});

		expect(createImpl).toHaveBeenCalledWith({
			customerId: "ctm_paddle_001",
			items: [{ priceId: "pri_pro_monthly", quantity: 1 }],
			collectionMode: "automatic",
		});
	});

	test("throws when transaction has no checkout.url (Paddle returned manual)", async () => {
		const paddleClient = makePaddleClientStub({
			createImpl: async () => ({ id: "txn_003", checkout: { url: null } }),
		});

		await expect(
			executePaddleCheckoutAction({
				ctx: makeCtx(),
				paddleClient,
				checkoutAction: action,
			}),
		).rejects.toThrow(/checkout url/i);
	});
});

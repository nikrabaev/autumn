import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

const transactionsCreate = mock(async () => {
	throw new Error("transactions.create should not be called for free attach");
});

mock.module("@/external/paddle/paddleClient", () => ({
	createPaddleClient: () => ({
		transactions: { create: transactionsCreate },
		customers: {
			list: () => ({ next: async () => ({ value: undefined, done: true }) }),
			create: async () => ({ id: "ctm_free_001", email: "x@example.com" }),
			get: async () => ({ id: "ctm_free_001", email: "x@example.com" }),
		},
	}),
	getPaddleWebhookSecret: () => "stub_webhook_secret",
}));

describe("paddle/checkout: free attach", () => {
	const customerId = "paddle-free-attach";

	const freeProduct = products.base({
		id: "free",
		items: [items.free({ featureId: "messages", includedUsage: 10 })],
	});

	beforeAll(() => {
		transactionsCreate.mockClear();
	});
	afterAll(() => {
		transactionsCreate.mockClear();
	});

	test("free attach issues zero SDK calls and payment_url is null", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [freeProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const result = await autumnV1.attach({
			customer_id: customerId,
			product_id: `free_${customerId}`,
		});

		expect(transactionsCreate).toHaveBeenCalledTimes(0);
		expect(result.payment_url).toBeNull();
	});
});

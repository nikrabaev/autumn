import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/checkout: response includes paddle_checkout block", () => {
	const customerId = "paddle-checkout-shape";

	const messagesItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({
		id: "pro",
		items: [messagesItem],
	});

	test("paid attach for a Paddle org returns paddle_checkout with transaction_id, items, customer.email", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({ email: "buyer@example.com" }),
			],
			actions: [],
		});

		const result = (await autumnV1.attach({
			customer_id: customerId,
			product_id: `pro_${customerId}`,
		})) as {
			payment_url?: string | null;
			paddle_checkout?: {
				transaction_id: string;
				items: Array<{ price_id: string; quantity: number }>;
				customer: { email: string };
			};
		};

		expect(result.paddle_checkout).toBeDefined();
		expect(result.paddle_checkout?.transaction_id).toMatch(/^txn_/);
		expect(result.paddle_checkout?.items.length).toBeGreaterThan(0);
		expect(result.paddle_checkout?.items[0].price_id).toMatch(/^pri_/);
		expect(result.paddle_checkout?.customer.email).toBe("buyer@example.com");
		// payment_url is still surfaced as a redirect fallback
		expect(typeof result.payment_url).toBe("string");
	});

	test("free attach for a Paddle org has paddle_checkout undefined", async () => {
		const freeCustomerId = `${customerId}-free`;
		const freeProduct = products.base({
			id: "free",
			items: [items.monthlyMessages({ includedUsage: 5 })],
		});

		const { autumnV1 } = await initScenario({
			customerId: freeCustomerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [freeProduct] }),
				s.customer({ email: "free@example.com" }),
			],
			actions: [],
		});

		const result = (await autumnV1.attach({
			customer_id: freeCustomerId,
			product_id: `free_${freeCustomerId}`,
		})) as { paddle_checkout?: unknown };

		expect(result.paddle_checkout).toBeUndefined();
	});
});

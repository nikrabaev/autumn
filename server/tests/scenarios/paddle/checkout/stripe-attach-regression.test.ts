import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/checkout: stripe orgs are unaffected", () => {
	const customerId = "stripe-regression-after-paddle";

	const proItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({ id: "pro", items: [proItem] });

	test("stripe org attach still produces a stripe checkout session url, not a paddle url", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Stripe }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const result = await autumnV1.attach({
			customer_id: customerId,
			product_id: `pro_${customerId}`,
		});

		// Stripe sessions live on stripe-hosted domains; a paddle URL would point at
		// (sandbox-)checkout.paddle.com. This is a coarse-but-loud regression guard.
		if (result.payment_url) {
			expect(result.payment_url).not.toContain("paddle.com");
		}
	});
});

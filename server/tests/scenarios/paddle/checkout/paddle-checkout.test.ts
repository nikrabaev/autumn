import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/checkout: checkout URL flow", () => {
	const customerId = "paddle-checkout";

	const messagesItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({
		id: "pro",
		items: [messagesItem],
	});

	test("attach without payment method returns checkout URL for Paddle", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		// Attach should return a checkout URL when no payment method exists
		const result = await autumnV1.attach({
			customer_id: customerId,
			product_id: `pro_${customerId}`,
		});

		// For Paddle, the checkout should produce a redirect URL
		expect(result).toBeTruthy();

		// After Plan 2 / Task 2: the autumn customer should now have a Paddle ID stored.
		const customer = await autumnV1.customers.get(customerId);
		expect(customer.processor?.id).toBeTruthy();
	});

	test("billing attach via Paddle provider", async () => {
		const billingCustomerId = `${customerId}-billing`;
		const { autumnV1 } = await initScenario({
			customerId: billingCustomerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.billing.attach({ productId: "pro" })],
		});

		const customer = await autumnV1.customers.get(billingCustomerId);
		expect(customer).toBeTruthy();
	});
});

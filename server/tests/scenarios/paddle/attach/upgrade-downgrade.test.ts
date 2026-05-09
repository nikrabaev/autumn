import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { expectProductAttachedProviderAgnostic } from "@tests/utils/expectUtils/expectProviderCorrect.js";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/attach: upgrade and downgrade", () => {
	const customerId = "paddle-upgrade-downgrade";

	const messagesItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({
		id: "pro",
		items: [messagesItem],
	});

	const proAnnualProduct = products.pro({
		id: "pro-annual",
		items: [messagesItem],
	});

	test("upgrade from pro to pro-annual via Paddle", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct, proAnnualProduct] }),
				s.customer({}),
			],
			actions: [
				s.attach({ productId: "pro" }),
				s.attach({ productId: "pro-annual" }),
			],
		});

		const customer = await autumnV1.customers.get(customerId);
		expect(customer).toBeTruthy();

		// Should have the upgraded product
		expectProductAttachedProviderAgnostic({
			customerProducts: customer.products ?? [],
			productId: `pro-annual_${customerId}`,
			status: "active",
		});
	});

	test("downgrade from pro-annual to pro via Paddle", async () => {
		const downgradeCustomerId = `${customerId}-downgrade`;
		const { autumnV1 } = await initScenario({
			customerId: downgradeCustomerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct, proAnnualProduct] }),
				s.customer({}),
			],
			actions: [
				s.attach({ productId: "pro-annual" }),
				s.attach({ productId: "pro" }),
			],
		});

		const customer = await autumnV1.customers.get(downgradeCustomerId);
		expect(customer).toBeTruthy();
	});
});

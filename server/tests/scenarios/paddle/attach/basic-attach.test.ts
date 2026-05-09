import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { expectProductAttachedProviderAgnostic } from "@tests/utils/expectUtils/expectProviderCorrect.js";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/attach: basic product attachment", () => {
	const customerId = "paddle-basic-attach";

	const proItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({
		id: "pro",
		items: [proItem],
	});

	const freeProduct = products.base({
		id: "free",
		items: [items.free({ featureId: proItem.feature_id, includedUsage: 10 })],
	});

	test("attach paid product via Paddle provider", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct, freeProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});

		const customer = await autumnV1.customers.get(customerId);
		expect(customer).toBeTruthy();

		expectProductAttachedProviderAgnostic({
			customerProducts: customer.products ?? [],
			productId: `pro_${customerId}`,
			status: "active",
		});
	});

	test("attach free product via Paddle provider", async () => {
		const { autumnV1 } = await initScenario({
			customerId: `${customerId}-free`,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [freeProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "free" })],
		});

		const customer = await autumnV1.customers.get(`${customerId}-free`);
		expect(customer).toBeTruthy();

		expectProductAttachedProviderAgnostic({
			customerProducts: customer.products ?? [],
			productId: `free_${customerId}-free`,
			status: "active",
		});
	});
});

import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/cancel: cancel and resubscribe lifecycle", () => {
	const customerId = "paddle-cancel-resub";

	const messagesItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({
		id: "pro",
		items: [messagesItem],
	});

	test("cancel and resubscribe via Paddle", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [
				s.attach({ productId: "pro" }),
				s.cancel({ productId: "pro" }),
				s.attach({ productId: "pro" }),
			],
		});

		const customer = await autumnV1.customers.get(customerId);
		expect(customer).toBeTruthy();

		// Should have an active product after resubscribe
		const activeProducts = (customer.products ?? []).filter(
			(p: { status: string }) => p.status === "active",
		);
		expect(activeProducts.length).toBeGreaterThan(0);
	});

	test("cancel with end-of-cycle via Paddle", async () => {
		const eocCustomerId = `${customerId}-eoc`;
		const { autumnV1 } = await initScenario({
			customerId: eocCustomerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [
				s.attach({ productId: "pro" }),
				s.updateSubscription({
					productId: "pro",
					cancelAction: "cancel_end_of_cycle",
				}),
			],
		});

		const customer = await autumnV1.customers.get(eocCustomerId);
		expect(customer).toBeTruthy();
	});
});

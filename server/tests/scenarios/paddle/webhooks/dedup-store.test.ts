import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { markPaddleEventProcessed } from "@/external/paddle/webhookEvents/markPaddleEventProcessed";

describe("paddle/webhooks: dedup store", () => {
	const customerId = "paddle-dedup";
	const proProduct = products.base({
		id: "pro",
		items: [items.monthlyMessages({ includedUsage: 100 })],
	});

	test("first call returns true; second call returns false (no duplicate row)", async () => {
		const { ctx } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const first = await markPaddleEventProcessed({
			db: ctx.db,
			notificationId: "ntf_dedup_test_1",
			eventType: "subscription.created",
			orgId: ctx.org.id,
		});
		const second = await markPaddleEventProcessed({
			db: ctx.db,
			notificationId: "ntf_dedup_test_1",
			eventType: "subscription.created",
			orgId: ctx.org.id,
		});

		expect(first).toBe(true);
		expect(second).toBe(false);
	});
});

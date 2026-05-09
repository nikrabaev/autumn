import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/plan-items: paddle_price_id round-trips through save", () => {
	const customerId = "paddle-priceid-roundtrip";

	test("usage price with paddle_price_id is preserved on save and re-fetch", async () => {
		const messagesItem = {
			...items.monthlyMessages({ includedUsage: 100 }),
			price_config: { paddle_price_id: "pri_valid_001" },
		};
		const proProduct = products.base({
			id: "pro",
			items: [messagesItem],
		});

		const { axiosInstance } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const productId = `pro_${customerId}`;
		const { data } = await axiosInstance.get(
			`/v1/products/${productId}/internal`,
		);
		const usageItem = data.product.items.find(
			(i: { feature_id?: string | null }) =>
				i.feature_id != null && i.feature_id !== "",
		);
		expect(usageItem.price_config?.paddle_price_id).toBe("pri_valid_001");
	});
});

import { describe, expect, test } from "bun:test";
import {
	type AutumnBillingPlan,
	type FullCusProduct,
	ProcessorType,
} from "@autumn/shared";
import { addPaddleTransactionIdToBillingPlan } from "@/internal/billing/v2/execute/addPaddleTransactionIdToBillingPlan";

const makeCustomerProduct = (id: string): FullCusProduct =>
	({
		id,
		processor: null,
		fullProduct: {
			id: "pro",
			prices: [{ id: "price_001", config: { paddle_price_id: "pri_001" } }],
		},
	}) as unknown as FullCusProduct;

describe("addPaddleTransactionIdToBillingPlan", () => {
	test("writes processor = { type: 'paddle', id } onto every insertCustomerProducts row", () => {
		const plan: AutumnBillingPlan = {
			insertCustomerProducts: [
				makeCustomerProduct("cp_a"),
				makeCustomerProduct("cp_b"),
			],
		} as unknown as AutumnBillingPlan;

		addPaddleTransactionIdToBillingPlan({
			autumnBillingPlan: plan,
			paddleTransactionId: "txn_001",
		});

		for (const cp of plan.insertCustomerProducts) {
			expect(cp.processor).toEqual({ type: ProcessorType.Paddle, id: "txn_001" });
		}
	});

	test("is a no-op when there are no insertCustomerProducts", () => {
		const plan: AutumnBillingPlan = {
			insertCustomerProducts: [],
		} as unknown as AutumnBillingPlan;

		expect(() =>
			addPaddleTransactionIdToBillingPlan({
				autumnBillingPlan: plan,
				paddleTransactionId: "txn_001",
			}),
		).not.toThrow();
	});
});

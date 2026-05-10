import { describe, expect, test } from "bun:test";
import {
	type AutumnBillingPlan,
	type BillingContext,
	type FullCusProduct,
	ProcessorType,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { buildPaddleCheckoutAction } from "@/internal/billing/v2/providers/paddle/actionBuilders/buildPaddleCheckoutAction";

const ctx = {} as AutumnContext;

const makeBillingContext = ({
	paddleCustomerId,
	successUrl,
}: {
	paddleCustomerId?: string;
	successUrl?: string;
}): BillingContext =>
	({
		successUrl,
		providerContext: paddleCustomerId
			? {
					_providerType: ProcessorType.Paddle,
					paddleCustomer: { id: paddleCustomerId },
				}
			: { _providerType: ProcessorType.Paddle },
	}) as unknown as BillingContext;

const makeAutumnBillingPlan = ({
	insertCustomerProducts,
}: {
	insertCustomerProducts: FullCusProduct[];
}): AutumnBillingPlan =>
	({ insertCustomerProducts }) as unknown as AutumnBillingPlan;

const makeCustomerProductWithPaddlePrice = ({
	productId,
	paddlePriceId,
	priceId,
}: {
	productId: string;
	paddlePriceId: string | undefined;
	priceId: string;
}): FullCusProduct =>
	({
		fullProduct: {
			id: productId,
			prices: [
				{
					id: priceId,
					config: paddlePriceId ? { paddle_price_id: paddlePriceId } : {},
				},
			],
		},
	}) as unknown as FullCusProduct;

describe("buildPaddleCheckoutAction", () => {
	test("returns action with collectionMode automatic and items mapped from paddle_price_id", () => {
		const action = buildPaddleCheckoutAction({
			ctx,
			billingContext: makeBillingContext({
				paddleCustomerId: "ctm_paddle_001",
				successUrl: "https://example.com/return",
			}),
			autumnBillingPlan: makeAutumnBillingPlan({
				insertCustomerProducts: [
					makeCustomerProductWithPaddlePrice({
						productId: "pro",
						paddlePriceId: "pri_pro_monthly",
						priceId: "price_001",
					}),
				],
			}),
		});

		expect(action).toEqual({
			type: "checkout",
			customerId: "ctm_paddle_001",
			items: [{ priceId: "pri_pro_monthly", quantity: 1 }],
			collectionMode: "automatic",
			returnUrl: "https://example.com/return",
		});
	});

	test("returns undefined when no insertCustomerProducts", () => {
		const action = buildPaddleCheckoutAction({
			ctx,
			billingContext: makeBillingContext({ paddleCustomerId: "ctm_x" }),
			autumnBillingPlan: makeAutumnBillingPlan({ insertCustomerProducts: [] }),
		});

		expect(action).toBeUndefined();
	});

	test("returns undefined when no priced items (free plan)", () => {
		const cp = {
			fullProduct: { id: "free", prices: [] },
		} as unknown as FullCusProduct;

		const action = buildPaddleCheckoutAction({
			ctx,
			billingContext: makeBillingContext({ paddleCustomerId: "ctm_x" }),
			autumnBillingPlan: makeAutumnBillingPlan({
				insertCustomerProducts: [cp],
			}),
		});

		expect(action).toBeUndefined();
	});

	test("throws RecaseError(invalid_inputs) when a price is missing paddle_price_id", () => {
		expect(() =>
			buildPaddleCheckoutAction({
				ctx,
				billingContext: makeBillingContext({ paddleCustomerId: "ctm_x" }),
				autumnBillingPlan: makeAutumnBillingPlan({
					insertCustomerProducts: [
						makeCustomerProductWithPaddlePrice({
							productId: "pro",
							paddlePriceId: undefined,
							priceId: "price_pro_monthly",
						}),
					],
				}),
			}),
		).toThrow(/price_pro_monthly/);
	});

	test("throws RecaseError(invalid_inputs) when paddleCustomer.id is missing", () => {
		expect(() =>
			buildPaddleCheckoutAction({
				ctx,
				billingContext: makeBillingContext({ paddleCustomerId: undefined }),
				autumnBillingPlan: makeAutumnBillingPlan({
					insertCustomerProducts: [
						makeCustomerProductWithPaddlePrice({
							productId: "pro",
							paddlePriceId: "pri_pro_monthly",
							priceId: "price_001",
						}),
					],
				}),
			}),
		).toThrow(/Paddle customer/);
	});
});

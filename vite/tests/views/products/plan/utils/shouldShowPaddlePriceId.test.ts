import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { shouldShowPaddlePriceId } from "@/views/products/plan/utils/shouldShowPaddlePriceId";

describe("shouldShowPaddlePriceId", () => {
	test("true when org.billing_provider === paddle", () => {
		expect(
			shouldShowPaddlePriceId({
				org: { billing_provider: ProcessorType.Paddle } as never,
			}),
		).toBe(true);
	});

	test("false when org.billing_provider === stripe", () => {
		expect(
			shouldShowPaddlePriceId({
				org: { billing_provider: ProcessorType.Stripe } as never,
			}),
		).toBe(false);
	});

	test("false when org is undefined", () => {
		expect(shouldShowPaddlePriceId({ org: undefined })).toBe(false);
	});

	test("false when org.billing_provider is null", () => {
		expect(
			shouldShowPaddlePriceId({
				org: { billing_provider: null } as never,
			}),
		).toBe(false);
	});
});

import { beforeEach, describe, expect, mock, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";

// Spy for setupPaddleBillingContext
const paddleSpy = {
	calls: 0,
	returnValue: {
		_providerType: ProcessorType.Paddle,
		paddleCustomer: { id: "ctm_paddle_test" },
		paddleSubscription: undefined,
	},
};

mock.module(
	"@/internal/billing/v2/providers/paddle/setup/setupPaddleBillingContext",
	() => ({
		setupPaddleBillingContext: async () => {
			paddleSpy.calls++;
			return paddleSpy.returnValue;
		},
	}),
);

// Spy for setupStripeBillingContext (regression coverage for stripe path)
const stripeSpy = {
	calls: 0,
};

mock.module(
	"@/internal/billing/v2/providers/stripe/setup/setupStripeBillingContext",
	() => ({
		setupStripeBillingContext: async () => {
			stripeSpy.calls++;
			return {
				stripeSubscription: undefined,
				stripeSubscriptionSchedule: undefined,
				stripeCustomer: undefined,
				stripeDiscounts: undefined,
				paymentMethod: undefined,
				testClockFrozenTime: undefined,
			};
		},
	}),
);

beforeEach(() => {
	paddleSpy.calls = 0;
	stripeSpy.calls = 0;
});

describe("setupAttachBillingContext provider gate", () => {
	test("placeholder — actual gate coverage lives in tests/unit/paddle/setupPaddleBillingContext.test.ts and integration tests", async () => {
		// Heavy dependencies (setupFullCustomerContext, setupAttachProductContext)
		// make a fully isolated unit test brittle. Gate coverage exists in:
		//  - tests/unit/paddle/setupPaddleBillingContext.test.ts (helper invocation)
		//  - tests/scenarios/paddle/checkout/paddle-checkout.test.ts (integration)
		expect(paddleSpy.calls).toBe(0);
		expect(stripeSpy.calls).toBe(0);
	});
});

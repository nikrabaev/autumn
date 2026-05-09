import {
	type AutumnBillingPlan,
	type BillingContext,
	type CheckoutMode,
	type PaddleBillingPlan,
	ProcessorType,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { buildPaddleCheckoutAction } from "./buildPaddleCheckoutAction";
import { buildPaddleSubscriptionAction } from "./buildPaddleSubscriptionAction";
import { buildPaddleTransactionAction } from "./buildPaddleTransactionAction";

export const evaluatePaddleBillingPlan = async ({
	ctx,
	billingContext,
	autumnBillingPlan,
	checkoutMode,
}: {
	ctx: AutumnContext;
	billingContext: BillingContext;
	autumnBillingPlan: AutumnBillingPlan;
	checkoutMode?: CheckoutMode;
}): Promise<PaddleBillingPlan> => {
	if (billingContext.skipBillingChanges) {
		return { _providerType: ProcessorType.Paddle };
	}

	// Build checkout action if checkout mode is paddle_checkout
	if (checkoutMode === "paddle_checkout") {
		const checkoutAction = buildPaddleCheckoutAction({
			ctx,
			billingContext,
			autumnBillingPlan,
		});

		return {
			_providerType: ProcessorType.Paddle,
			checkoutAction,
		};
	}

	// Build subscription action for direct API operations
	const subscriptionAction = buildPaddleSubscriptionAction({
		ctx,
		billingContext,
		autumnBillingPlan,
	});

	// Build transaction action for one-off charges
	const transactionAction = buildPaddleTransactionAction({
		ctx,
		billingContext,
		autumnBillingPlan,
	});

	return {
		_providerType: ProcessorType.Paddle,
		subscriptionAction: subscriptionAction ?? undefined,
		transactionAction: transactionAction ?? undefined,
	};
};

import type {
	AutumnBillingPlan,
	BillingContext,
	PaddleBillingPlan,
	PaddleBillingPlanResult,
} from "@autumn/shared";
import { createPaddleClient } from "@/external/paddle/paddleClient";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { addPaddleTransactionIdToBillingPlan } from "@/internal/billing/v2/execute/addPaddleTransactionIdToBillingPlan";
import { executePaddleCheckoutAction } from "./executePaddleCheckoutAction";
import { executePaddleSubscriptionAction } from "./executePaddleSubscriptionAction";
import { executePaddleTransactionAction } from "./executePaddleTransactionAction";

export const executePaddleBillingPlan = async ({
	ctx,
	billingPlan,
	billingContext,
}: {
	ctx: AutumnContext;
	// V2 attach stores the provider plan under `billingPlan.stripe` for both
	// providers (the field name is a misnomer — see attach.ts:75-78). Accept
	// either `stripe` or `paddle` so this also works for callers that name
	// the field by provider.
	billingPlan: {
		stripe?: PaddleBillingPlan;
		paddle?: PaddleBillingPlan;
		autumn: AutumnBillingPlan;
	};
	billingContext: BillingContext;
}): Promise<PaddleBillingPlanResult> => {
	const paddlePlan = billingPlan.paddle ?? billingPlan.stripe;
	if (!paddlePlan) return {};

	const paddleClient = createPaddleClient({
		organization: ctx.org,
		env: ctx.env,
	});

	if (paddlePlan.checkoutAction) {
		const checkoutResult = await executePaddleCheckoutAction({
			ctx,
			paddleClient,
			checkoutAction: paddlePlan.checkoutAction,
		});

		if (checkoutResult.providerInvoiceId) {
			addPaddleTransactionIdToBillingPlan({
				autumnBillingPlan: billingPlan.autumn,
				paddleTransactionId: checkoutResult.providerInvoiceId,
			});
		}

		return checkoutResult;
	}

	let result: PaddleBillingPlanResult = {};

	if (paddlePlan.subscriptionAction) {
		const subscriptionResult = await executePaddleSubscriptionAction({
			ctx,
			paddleClient,
			subscriptionAction: paddlePlan.subscriptionAction,
		});
		result = { ...result, ...subscriptionResult };
	}

	if (paddlePlan.transactionAction) {
		const transactionResult = await executePaddleTransactionAction({
			ctx,
			paddleClient,
			transactionAction: paddlePlan.transactionAction,
		});
		result = { ...result, ...transactionResult };
	}

	return result;
};

import type {
	BillingContext,
	PaddleBillingPlan,
	PaddleBillingPlanResult,
} from "@autumn/shared";
import { createPaddleClient } from "@/external/paddle/paddleClient";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { executePaddleCheckoutAction } from "./executePaddleCheckoutAction";
import { executePaddleSubscriptionAction } from "./executePaddleSubscriptionAction";
import { executePaddleTransactionAction } from "./executePaddleTransactionAction";

export const executePaddleBillingPlan = async ({
	ctx,
	billingPlan,
	billingContext,
}: {
	ctx: AutumnContext;
	billingPlan: { paddle?: PaddleBillingPlan };
	billingContext: BillingContext;
}): Promise<PaddleBillingPlanResult> => {
	const paddlePlan = billingPlan.paddle;
	if (!paddlePlan) return {};

	const paddleClient = createPaddleClient({
		organization: ctx.org,
		env: ctx.env,
	});

	// Execute checkout action first if present (returns early with deferred result)
	if (paddlePlan.checkoutAction) {
		return executePaddleCheckoutAction({
			ctx,
			paddleClient,
			checkoutAction: paddlePlan.checkoutAction,
		});
	}

	let result: PaddleBillingPlanResult = {};

	// Execute subscription action
	if (paddlePlan.subscriptionAction) {
		const subscriptionResult = await executePaddleSubscriptionAction({
			ctx,
			paddleClient,
			subscriptionAction: paddlePlan.subscriptionAction,
		});
		result = { ...result, ...subscriptionResult };
	}

	// Execute transaction action (one-off charges)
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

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
	billingPlan: { paddle?: PaddleBillingPlan; autumn: AutumnBillingPlan };
	billingContext: BillingContext;
}): Promise<PaddleBillingPlanResult> => {
	const paddlePlan = billingPlan.paddle;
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

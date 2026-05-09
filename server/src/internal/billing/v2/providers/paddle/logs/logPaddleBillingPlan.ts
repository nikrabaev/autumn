import type { BillingContext, PaddleBillingPlan } from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const logPaddleBillingPlan = ({
	ctx,
	paddleBillingPlan,
	billingContext,
}: {
	ctx: AutumnContext;
	paddleBillingPlan: PaddleBillingPlan;
	billingContext: BillingContext;
}) => {
	ctx.logger.info("Paddle billing plan:", {
		subscriptionAction: paddleBillingPlan.subscriptionAction?.type,
		transactionAction: paddleBillingPlan.transactionAction?.type,
		checkoutAction: paddleBillingPlan.checkoutAction?.type,
	});
};

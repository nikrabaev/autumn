import type {
	PaddleBillingPlanResult,
	PaddleSubscriptionAction,
} from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const executePaddleSubscriptionAction = async ({
	ctx,
	paddleClient,
	subscriptionAction,
}: {
	ctx: AutumnContext;
	paddleClient: Paddle;
	subscriptionAction: PaddleSubscriptionAction;
}): Promise<PaddleBillingPlanResult> => {
	switch (subscriptionAction.type) {
		case "create": {
			// In Paddle, subscriptions are typically created via checkout/transactions
			// Direct subscription creation requires a transaction with checkout URL
			ctx.logger.info(
				"Paddle subscription create action - requires checkout flow",
			);
			return {};
		}

		case "update": {
			if (!subscriptionAction.paddleSubscriptionId) return {};

			const updatedSubscription = await paddleClient.subscriptions.update(
				subscriptionAction.paddleSubscriptionId,
				{
					items: subscriptionAction.items?.map((item) => ({
						priceId: item.priceId,
						quantity: item.quantity,
					})),
					prorationBillingMode:
						subscriptionAction.prorationBillingMode as never,
				},
			);

			return {
				paddleSubscription: updatedSubscription,
				providerSubscriptionId: updatedSubscription.id,
			};
		}

		case "cancel": {
			if (!subscriptionAction.paddleSubscriptionId) return {};

			const canceledSubscription = await paddleClient.subscriptions.cancel(
				subscriptionAction.paddleSubscriptionId,
				{
					effectiveFrom:
						(subscriptionAction.cancelEffectiveFrom as never) ??
						"next_billing_period",
				},
			);

			return {
				paddleSubscription: canceledSubscription,
				providerSubscriptionId: canceledSubscription.id,
			};
		}

		default:
			return {};
	}
};

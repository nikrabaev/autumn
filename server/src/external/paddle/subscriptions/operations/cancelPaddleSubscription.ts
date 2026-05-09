import type { EffectiveFrom, Paddle } from "@paddle/paddle-node-sdk";

export const cancelPaddleSubscription = async ({
	paddleClient,
	subscriptionId,
	effectiveFrom = "next_billing_period",
}: {
	paddleClient: Paddle;
	subscriptionId: string;
	effectiveFrom?: EffectiveFrom;
}) => {
	return paddleClient.subscriptions.cancel(subscriptionId, {
		effectiveFrom,
	});
};

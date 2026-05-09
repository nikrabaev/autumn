import type { Paddle } from "@paddle/paddle-node-sdk";

export const getPaddleSubscription = async ({
	paddleClient,
	subscriptionId,
}: {
	paddleClient: Paddle;
	subscriptionId: string;
}) => {
	return paddleClient.subscriptions.get(subscriptionId);
};

import type {
	Paddle,
	SubscriptionProrationBillingMode,
	UpdateSubscriptionRequestBody,
} from "@paddle/paddle-node-sdk";

export const updatePaddleSubscription = async ({
	paddleClient,
	subscriptionId,
	items,
	prorationBillingMode,
}: {
	paddleClient: Paddle;
	subscriptionId: string;
	items?: UpdateSubscriptionRequestBody["items"];
	prorationBillingMode?: SubscriptionProrationBillingMode;
}) => {
	return paddleClient.subscriptions.update(subscriptionId, {
		items,
		prorationBillingMode,
	});
};

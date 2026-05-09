import type {
	Paddle,
	SubscriptionProrationBillingMode,
	UpdateSubscriptionRequestBody,
} from "@paddle/paddle-node-sdk";

export const previewUpdatePaddleSubscription = async ({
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
	return paddleClient.subscriptions.previewUpdate(subscriptionId, {
		items,
		prorationBillingMode,
	});
};

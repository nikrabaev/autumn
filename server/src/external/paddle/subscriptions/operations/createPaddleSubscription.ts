import type { Paddle } from "@paddle/paddle-node-sdk";

export const createPaddleSubscription = async ({
	paddleClient,
	customerId,
	items,
	collectionMode = "automatic",
}: {
	paddleClient: Paddle;
	customerId: string;
	items: Array<{
		priceId: string;
		quantity: number;
	}>;
	collectionMode?: "automatic" | "manual";
}) => {
	// Paddle subscriptions are created via transactions with checkout URLs
	// or via the API with existing payment methods
	const transaction = await paddleClient.transactions.create({
		customerId,
		items: items.map((item) => ({
			priceId: item.priceId,
			quantity: item.quantity,
		})),
		collectionMode,
	});

	return transaction;
};

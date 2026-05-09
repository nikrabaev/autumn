import type { Paddle } from "@paddle/paddle-node-sdk";

export const getPaddleTransaction = async ({
	paddleClient,
	transactionId,
}: {
	paddleClient: Paddle;
	transactionId: string;
}) => {
	return paddleClient.transactions.get(transactionId);
};

import type {
	CreateTransactionRequestBody,
	Paddle,
} from "@paddle/paddle-node-sdk";

export const createPaddleTransaction = async ({
	paddleClient,
	params,
}: {
	paddleClient: Paddle;
	params: CreateTransactionRequestBody;
}) => {
	return paddleClient.transactions.create(params);
};

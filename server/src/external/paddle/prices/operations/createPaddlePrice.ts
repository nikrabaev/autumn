import type { CreatePriceRequestBody, Paddle } from "@paddle/paddle-node-sdk";

export const createPaddlePrice = async ({
	paddleClient,
	params,
}: {
	paddleClient: Paddle;
	params: CreatePriceRequestBody;
}) => {
	return paddleClient.prices.create(params);
};

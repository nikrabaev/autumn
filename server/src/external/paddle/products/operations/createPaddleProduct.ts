import type { CreateProductRequestBody, Paddle } from "@paddle/paddle-node-sdk";

export const createPaddleProduct = async ({
	paddleClient,
	params,
}: {
	paddleClient: Paddle;
	params: CreateProductRequestBody;
}) => {
	return paddleClient.products.create(params);
};

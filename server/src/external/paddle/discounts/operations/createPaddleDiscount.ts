import type {
	CreateDiscountRequestBody,
	Paddle,
} from "@paddle/paddle-node-sdk";

export const createPaddleDiscount = async ({
	paddleClient,
	params,
}: {
	paddleClient: Paddle;
	params: CreateDiscountRequestBody;
}) => {
	return paddleClient.discounts.create(params);
};

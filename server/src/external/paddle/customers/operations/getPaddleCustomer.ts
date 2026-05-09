import type { Paddle } from "@paddle/paddle-node-sdk";

export const getPaddleCustomer = async ({
	paddleClient,
	customerId,
}: {
	paddleClient: Paddle;
	customerId: string;
}) => {
	return paddleClient.customers.get(customerId);
};

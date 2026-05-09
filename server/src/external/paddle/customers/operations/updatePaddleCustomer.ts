import type {
	Paddle,
	UpdateCustomerRequestBody,
} from "@paddle/paddle-node-sdk";

export const updatePaddleCustomer = async ({
	paddleClient,
	customerId,
	updates,
}: {
	paddleClient: Paddle;
	customerId: string;
	updates: UpdateCustomerRequestBody;
}) => {
	return paddleClient.customers.update(customerId, updates);
};

import type { Paddle } from "@paddle/paddle-node-sdk";

export const createPaddleCustomer = async ({
	paddleClient,
	email,
	name,
}: {
	paddleClient: Paddle;
	email?: string;
	name?: string;
}) => {
	const customer = await paddleClient.customers.create({
		email: email ?? "",
		name: name ?? undefined,
	});

	return customer;
};

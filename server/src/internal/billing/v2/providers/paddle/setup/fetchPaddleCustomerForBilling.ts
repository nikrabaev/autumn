import type { Customer, Paddle } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const fetchPaddleCustomerForBilling = async ({
	ctx,
	paddleClient,
}: {
	ctx: AutumnContext;
	paddleClient: Paddle;
}): Promise<Customer | null> => {
	// TODO: Look up Paddle customer ID from Autumn customer's processor data
	// For now, return null - customer will be created during execution
	return null;
};

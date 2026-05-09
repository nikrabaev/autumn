import type { Paddle, Subscription } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const fetchPaddleSubscriptionForBilling = async ({
	ctx,
	paddleClient,
}: {
	ctx: AutumnContext;
	paddleClient: Paddle;
}): Promise<Subscription | null> => {
	// TODO: Look up Paddle subscription from the customer product's provider_id
	// For now, return null
	return null;
};

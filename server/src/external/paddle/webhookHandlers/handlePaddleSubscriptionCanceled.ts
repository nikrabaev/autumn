import type { Subscription } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const handlePaddleSubscriptionCanceled = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: Subscription;
}) => {
	ctx.logger.info(`Paddle subscription canceled: ${subscription.id}`);

	// TODO: Implement subscription canceled handler
	// - Update subscription status
	// - Handle customer product status change
};

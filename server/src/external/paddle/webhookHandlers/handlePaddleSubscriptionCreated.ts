import type { Subscription } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const handlePaddleSubscriptionCreated = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: Subscription;
}) => {
	ctx.logger.info(
		`Paddle subscription created: ${subscription.id} for customer ${subscription.customerId}`,
	);

	// TODO: Implement subscription created handler
	// - Upsert subscription record
	// - Link to customer product
};

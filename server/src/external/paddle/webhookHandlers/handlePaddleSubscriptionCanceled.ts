import { CusProductStatus, customerProducts } from "@autumn/shared";
import type { SubscriptionNotification } from "@paddle/paddle-node-sdk";
import { arrayContains } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const handlePaddleSubscriptionCanceled = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: SubscriptionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(`Paddle subscription.canceled: sub=${subscription.id}`);

	const canceledAtMs = subscription.canceledAt
		? new Date(subscription.canceledAt).getTime()
		: Date.now();

	const updated = await db
		.update(customerProducts)
		.set({
			status: CusProductStatus.Expired,
			canceled: true,
			canceled_at: canceledAtMs,
			updated_at: Date.now(),
		})
		.where(arrayContains(customerProducts.subscription_ids, [subscription.id]))
		.returning({ id: customerProducts.id });

	if (updated.length === 0) {
		logger.warn(
			`subscription.canceled: no customer_product matched paddle sub ${subscription.id}`,
		);
	}
};

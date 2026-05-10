import { customerProducts, subscriptions } from "@autumn/shared";
import type { SubscriptionNotification } from "@paddle/paddle-node-sdk";
import { arrayContains, eq } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { parseSubscriptionPeriod } from "./_helpers/parseSubscriptionPeriod";

export const handlePaddleSubscriptionUpdated = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: SubscriptionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(
		`Paddle subscription.updated: sub=${subscription.id} status=${subscription.status}`,
	);

	if (subscription.scheduledChange) {
		logger.info(
			`subscription.updated has scheduled change: action=${subscription.scheduledChange.action} effectiveAt=${subscription.scheduledChange.effectiveAt}`,
		);
	}

	const subscriptionRow = await db.query.subscriptions.findFirst({
		where: (sub, { eq }) => eq(sub.provider_id, subscription.id),
	});
	if (!subscriptionRow) {
		logger.warn(
			`subscription.updated: no autumn subscription for paddle id ${subscription.id}; skipping`,
		);
		return;
	}

	const { startSec, endSec } = parseSubscriptionPeriod({
		currentBillingPeriod: subscription.currentBillingPeriod,
	});
	await db
		.update(subscriptions)
		.set({
			current_period_start: startSec,
			current_period_end: endSec,
		})
		.where(eq(subscriptions.id, subscriptionRow.id));

	// Sync canceled_at on the cusProduct if Paddle delivered one.
	if (subscription.canceledAt) {
		await db
			.update(customerProducts)
			.set({
				canceled_at: new Date(subscription.canceledAt).getTime(),
				canceled: true,
				updated_at: Date.now(),
			})
			.where(
				arrayContains(customerProducts.subscription_ids, [subscription.id]),
			);
	}

	// Items / price binding are intentionally not mirrored here; log the diff.
	logger.debug(
		`subscription.updated items: ${subscription.items.map((i) => i.price?.id).join(",")}`,
	);
};

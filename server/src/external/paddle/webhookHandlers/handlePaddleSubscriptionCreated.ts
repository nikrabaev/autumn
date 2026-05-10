import {
	CusProductStatus,
	customerProducts,
	ProcessorType,
	subscriptions,
} from "@autumn/shared";
import type { SubscriptionCreatedNotification } from "@paddle/paddle-node-sdk";
import { eq, sql } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { generateId } from "@/utils/genUtils";
import { parseSubscriptionPeriod } from "./_helpers/parseSubscriptionPeriod";

export const handlePaddleSubscriptionCreated = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: SubscriptionCreatedNotification;
}): Promise<void> => {
	const { db, org, env, logger } = ctx;

	logger.info(
		`Paddle subscription.created: sub=${subscription.id} txn=${subscription.transactionId}`,
	);

	// 1. Locate the autumn cusProduct via the txn id stored at attach time.
	const matches = await db.query.customerProducts.findMany({
		where: (table, { and }) =>
			and(
				eq(sql`${table.processor}->>'id'`, subscription.transactionId ?? ""),
				eq(sql`${table.processor}->>'type'`, ProcessorType.Paddle),
			),
	});
	if (matches.length === 0) {
		logger.warn(
			`No customer_product found for paddle txn ${subscription.transactionId}; skipping`,
		);
		return;
	}
	if (matches.length > 1) {
		logger.warn(
			`Multiple customer_products matched paddle txn ${subscription.transactionId}; using first`,
		);
	}
	const cusProduct = matches[0];

	// 2. Mutate cusProduct: status → active, processor.id → subscription id,
	//    subscription_ids ← [subscription.id]. autumn columns are Unix ms.
	const startedAtMs = subscription.startedAt
		? new Date(subscription.startedAt).getTime()
		: Date.now();

	await db
		.update(customerProducts)
		.set({
			status: CusProductStatus.Active,
			processor: { type: ProcessorType.Paddle, id: subscription.id },
			subscription_ids: [subscription.id],
			starts_at: startedAtMs,
			updated_at: Date.now(),
		})
		.where(eq(customerProducts.id, cusProduct.id));

	// 3. Insert/update a row in autumn's `subscriptions` table for paddle.
	const { startSec, endSec } = parseSubscriptionPeriod({
		currentBillingPeriod: subscription.currentBillingPeriod,
	});

	await db
		.insert(subscriptions)
		.values({
			id: generateId("sub"),
			org_id: org.id,
			env,
			provider_id: subscription.id,
			provider_type: ProcessorType.Paddle,
			usage_features: [],
			current_period_start: startSec,
			current_period_end: endSec,
			created_at: Math.floor(Date.now() / 1000),
		})
		.onConflictDoNothing();
};

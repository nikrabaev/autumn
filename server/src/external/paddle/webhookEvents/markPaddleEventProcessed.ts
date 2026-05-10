import { paddleWebhookEvents } from "@autumn/shared";
import type { DrizzleCli } from "@/db/initDrizzle.js";

/**
 * Inserts a notification row; returns true if newly inserted, false if it
 * already existed (i.e. this is a redelivery).
 */
export const markPaddleEventProcessed = async ({
	db,
	notificationId,
	eventType,
	orgId,
}: {
	db: DrizzleCli;
	notificationId: string;
	eventType: string;
	orgId: string;
}): Promise<boolean> => {
	const inserted = await db
		.insert(paddleWebhookEvents)
		.values({
			notification_id: notificationId,
			event_type: eventType,
			org_id: orgId,
		})
		.onConflictDoNothing({ target: paddleWebhookEvents.notification_id })
		.returning({ notification_id: paddleWebhookEvents.notification_id });

	return inserted.length === 1;
};

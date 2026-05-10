import type { InferInsertModel, InferSelectModel } from "drizzle-orm";
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const paddleWebhookEvents = pgTable(
	"paddle_webhook_events",
	{
		notification_id: text("notification_id").primaryKey().notNull(),
		event_type: text("event_type").notNull(),
		org_id: text("org_id").notNull(),
		received_at: timestamp("received_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(table) => [
		index("idx_paddle_webhook_events_org_received_at").on(
			table.org_id,
			table.received_at,
		),
	],
);

export type PaddleWebhookEvent = InferSelectModel<typeof paddleWebhookEvents>;
export type InsertPaddleWebhookEvent = InferInsertModel<
	typeof paddleWebhookEvents
>;

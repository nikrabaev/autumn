import type { InferInsertModel, InferSelectModel } from "drizzle-orm";
import { index, jsonb, numeric, pgTable, text } from "drizzle-orm/pg-core";
import { sqlNow } from "../../db/utils.js";

export enum ScheduledChangeStatus {
	Pending = "pending",
	Executed = "executed",
	Canceled = "canceled",
	Failed = "failed",
}

export interface ScheduledChangeAction {
	type: "update_subscription" | "cancel_subscription" | "change_plan";
	subscriptionId: string;
	targetProductId?: string;
	items?: Array<{
		priceId: string;
		quantity: number;
	}>;
	cancelEffectiveFrom?: string;
}

export const scheduledSubscriptionChanges = pgTable(
	"scheduled_subscription_changes",
	{
		id: text().primaryKey().notNull(),
		subscription_id: text("subscription_id").notNull(),
		org_id: text("org_id").notNull(),
		env: text().notNull(),
		execute_at: numeric({ mode: "number" }).notNull(),
		action: jsonb().$type<ScheduledChangeAction>().notNull(),
		status: text()
			.$type<ScheduledChangeStatus>()
			.notNull()
			.default(ScheduledChangeStatus.Pending),
		created_at: numeric({ mode: "number" }).notNull().default(sqlNow),
		executed_at: numeric({ mode: "number" }),
		error_message: text("error_message"),
	},
	(table) => [
		index("idx_scheduled_changes_status_execute_at").on(
			table.status,
			table.execute_at,
		),
		index("idx_scheduled_changes_subscription_id").on(table.subscription_id),
	],
);

export type ScheduledSubscriptionChange = InferSelectModel<
	typeof scheduledSubscriptionChanges
>;
export type InsertScheduledSubscriptionChange = InferInsertModel<
	typeof scheduledSubscriptionChanges
>;

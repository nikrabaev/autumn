import {
	type InsertScheduledSubscriptionChange,
	type ScheduledChangeAction,
	ScheduledChangeStatus,
	scheduledSubscriptionChanges,
} from "@autumn/shared";
import { and, eq } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const insertScheduledChange = async ({
	ctx,
	subscriptionId,
	executeAt,
	action,
}: {
	ctx: AutumnContext;
	subscriptionId: string;
	executeAt: number;
	action: ScheduledChangeAction;
}) => {
	const id = `ssc_${crypto.randomUUID().replace(/-/g, "")}`;

	const row: InsertScheduledSubscriptionChange = {
		id,
		subscription_id: subscriptionId,
		org_id: ctx.org.id,
		env: ctx.env,
		execute_at: executeAt,
		action,
		status: ScheduledChangeStatus.Pending,
	};

	await ctx.db.insert(scheduledSubscriptionChanges).values(row);

	ctx.logger.info(
		`Scheduled change ${id} for subscription ${subscriptionId} at ${new Date(executeAt).toISOString()}`,
	);

	return row;
};

export const cancelScheduledChange = async ({
	ctx,
	scheduledChangeId,
}: {
	ctx: AutumnContext;
	scheduledChangeId: string;
}) => {
	await ctx.db
		.update(scheduledSubscriptionChanges)
		.set({ status: ScheduledChangeStatus.Canceled })
		.where(
			and(
				eq(scheduledSubscriptionChanges.id, scheduledChangeId),
				eq(scheduledSubscriptionChanges.status, ScheduledChangeStatus.Pending),
			),
		);
};

export const cancelScheduledChangesForSubscription = async ({
	ctx,
	subscriptionId,
}: {
	ctx: AutumnContext;
	subscriptionId: string;
}) => {
	await ctx.db
		.update(scheduledSubscriptionChanges)
		.set({ status: ScheduledChangeStatus.Canceled })
		.where(
			and(
				eq(scheduledSubscriptionChanges.subscription_id, subscriptionId),
				eq(scheduledSubscriptionChanges.status, ScheduledChangeStatus.Pending),
			),
		);
};

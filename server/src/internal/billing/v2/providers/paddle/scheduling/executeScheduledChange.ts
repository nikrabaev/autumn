import {
	ScheduledChangeStatus,
	type ScheduledSubscriptionChange,
	scheduledSubscriptionChanges,
} from "@autumn/shared";
import { eq } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const executeScheduledChange = async ({
	ctx,
	scheduledChange,
}: {
	ctx: AutumnContext;
	scheduledChange: ScheduledSubscriptionChange;
}) => {
	const { action } = scheduledChange;

	ctx.logger.info(
		`Executing scheduled change ${scheduledChange.id}: ${action.type}`,
	);

	try {
		// Route based on action type
		switch (action.type) {
			case "cancel_subscription": {
				// TODO: Execute via billing pipeline
				ctx.logger.info(
					`Executing scheduled cancel for subscription ${action.subscriptionId}`,
				);
				break;
			}

			case "update_subscription": {
				// TODO: Execute via billing pipeline
				ctx.logger.info(
					`Executing scheduled update for subscription ${action.subscriptionId}`,
				);
				break;
			}

			case "change_plan": {
				// TODO: Execute via billing pipeline
				ctx.logger.info(
					`Executing scheduled plan change for subscription ${action.subscriptionId}`,
				);
				break;
			}
		}

		// Mark as executed
		await ctx.db
			.update(scheduledSubscriptionChanges)
			.set({
				status: ScheduledChangeStatus.Executed,
				executed_at: Date.now(),
			})
			.where(eq(scheduledSubscriptionChanges.id, scheduledChange.id));
	} catch (error) {
		const errorMessage =
			error instanceof Error ? error.message : "Unknown error";
		ctx.logger.error(
			`Failed to execute scheduled change ${scheduledChange.id}: ${errorMessage}`,
		);

		await ctx.db
			.update(scheduledSubscriptionChanges)
			.set({
				status: ScheduledChangeStatus.Failed,
				error_message: errorMessage,
			})
			.where(eq(scheduledSubscriptionChanges.id, scheduledChange.id));
	}
};

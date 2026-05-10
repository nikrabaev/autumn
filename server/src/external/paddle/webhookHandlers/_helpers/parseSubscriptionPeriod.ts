import type { SubscriptionTimePeriodNotification } from "@paddle/paddle-node-sdk";

/**
 * Converts Paddle's ISO-8601 billing period to the Unix-seconds shape
 * autumn's `subscriptions.current_period_*` columns expect.
 */
export const parseSubscriptionPeriod = ({
	currentBillingPeriod,
}: {
	currentBillingPeriod: SubscriptionTimePeriodNotification | null;
}): { startSec: number | null; endSec: number | null } => {
	if (!currentBillingPeriod) return { startSec: null, endSec: null };
	return {
		startSec: Math.floor(
			new Date(currentBillingPeriod.startsAt).getTime() / 1000,
		),
		endSec: Math.floor(
			new Date(currentBillingPeriod.endsAt).getTime() / 1000,
		),
	};
};

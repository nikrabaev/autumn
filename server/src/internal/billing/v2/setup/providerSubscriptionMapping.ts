import type { ProviderSubscriptionInfo } from "@autumn/shared";
import type Stripe from "stripe";
import { getLatestPeriodEnd } from "@/external/stripe/stripeSubUtils/convertSubUtils";

/**
 * Maps a Stripe subscription to provider-agnostic subscription info.
 */
export const stripeSubscriptionToProviderInfo = ({
	stripeSubscription,
}: {
	stripeSubscription?: Stripe.Subscription;
}): ProviderSubscriptionInfo | undefined => {
	if (!stripeSubscription) return undefined;

	return {
		status: stripeSubscription.status,
		trialEnd: stripeSubscription.trial_end ?? undefined,
		billingCycleAnchor: stripeSubscription.billing_cycle_anchor,
		currentPeriodEnd: getLatestPeriodEnd({ sub: stripeSubscription }),
	};
};

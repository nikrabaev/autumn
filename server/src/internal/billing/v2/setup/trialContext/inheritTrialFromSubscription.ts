import type { TrialContext } from "@autumn/shared";
import {
	isProviderSubscriptionTrialing,
	type ProviderSubscriptionInfo,
	secondsToMs,
} from "@autumn/shared";

/**
 * Inherits trial state from an existing billing subscription.
 * Used when merging into or downgrading from a trialing subscription.
 *
 * Returns undefined if subscription is not trialing.
 */
export const inheritTrialFromSubscription = ({
	providerSubscription,
}: {
	providerSubscription: ProviderSubscriptionInfo;
}): TrialContext | undefined => {
	if (!isProviderSubscriptionTrialing(providerSubscription)) {
		return undefined;
	}

	const trialEndsAt = secondsToMs(providerSubscription.trialEnd);

	return {
		freeTrial: null,
		trialEndsAt,
		appliesToBilling: true, // Always true - we only call this for paid recurring products
		cardRequired: true,
	};
};

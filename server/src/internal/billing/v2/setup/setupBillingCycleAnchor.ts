import type { TrialContext } from "@autumn/shared";
import {
	type FullCusProduct,
	type FullProduct,
	isCustomerProductFree,
	isCustomerProductOneOff,
	isFreeProduct,
	isOneOffProduct,
	isProviderSubscriptionTrialing,
	type ProviderSubscriptionInfo,
	secondsToMs,
} from "@autumn/shared";

/**
 * Determine the billing cycle anchor based on product transitions.
 */
export const setupBillingCycleAnchor = ({
	providerSubscription,
	customerProduct,
	newFullProduct,
	trialContext,
	currentEpochMs,
	requestedBillingCycleAnchor,
}: {
	providerSubscription?: ProviderSubscriptionInfo;
	customerProduct?: FullCusProduct;
	newFullProduct: FullProduct;
	trialContext?: TrialContext;
	currentEpochMs: number;
	requestedBillingCycleAnchor?: number | "now";
}): number | "now" => {
	if (requestedBillingCycleAnchor !== undefined) {
		return requestedBillingCycleAnchor;
	}

	const currentIsFree = isCustomerProductFree(customerProduct);
	const newIsFree = isFreeProduct({ prices: newFullProduct.prices });

	// Free -> Free: keep original anchor
	if (currentIsFree && newIsFree) {
		return customerProduct?.starts_at ?? "now";
	}

	const currentIsOneOff = isCustomerProductOneOff(customerProduct);
	const newIsOneOff = isOneOffProduct({ prices: newFullProduct.prices });

	// One-off -> One-off: keep original anchor
	if (currentIsOneOff && newIsOneOff) {
		return customerProduct?.starts_at ?? "now";
	}

	// If trialing:
	const trialEndsAtMs = isProviderSubscriptionTrialing(providerSubscription)
		? secondsToMs(providerSubscription?.trialEnd)
		: undefined;

	const newIsTrialing =
		(trialContext?.trialEndsAt && trialContext.trialEndsAt > currentEpochMs) ??
		trialEndsAtMs;

	// Billing cycle anchor = trial ends at if exists
	if (newIsTrialing) return trialContext?.trialEndsAt ?? "now";

	return secondsToMs(providerSubscription?.billingCycleAnchor) ?? "now";
};

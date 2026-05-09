import type { PaymentFailureCode } from "../../../api/billing/common/billingResponse";
import type { ProcessorType } from "../../genModels/genEnums";

export interface ProviderBillingPlan {
	_providerType: ProcessorType;
}

export interface ProviderBillingPlanResult {
	providerInvoiceId?: string;
	providerSubscriptionId?: string;
	deferred?: boolean;
	requiredAction?: {
		code: PaymentFailureCode;
		reason: string;
	};
}

export interface ProviderBillingContext {
	_providerType: ProcessorType;
	testClockFrozenTime?: number;
}

/**
 * Provider-agnostic subscription info used by shared billing setup functions.
 * Each provider maps its subscription type to this interface.
 */
export interface ProviderSubscriptionInfo {
	status: string;
	trialEnd?: number;
	billingCycleAnchor?: number;
	currentPeriodEnd?: number;
}

/**
 * Check if a provider subscription is in trialing status.
 */
export const isProviderSubscriptionTrialing = (
	subscription?: ProviderSubscriptionInfo,
): boolean => {
	if (!subscription) return false;
	return subscription.status === "trialing";
};

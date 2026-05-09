import type { ProcessorType } from "../../genModels/genEnums";
import type {
	ProviderBillingPlan,
	ProviderBillingPlanResult,
} from "./providerTypes";

/**
 * Base interface for billing providers (Stripe, Paddle, etc.)
 * Concrete implementations live in server/src/internal/billing/v2/providers/
 */
export interface BillingProvider {
	type: ProcessorType;
	evaluateBillingPlan(params: {
		[key: string]: unknown;
	}): Promise<ProviderBillingPlan>;
	executeBillingPlan(params: {
		[key: string]: unknown;
	}): Promise<ProviderBillingPlanResult>;
}

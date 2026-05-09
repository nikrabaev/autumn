import {
	type AutumnBillingPlan,
	type BillingContext,
	type BillingPlan,
	type BillingProvider,
	type CheckoutMode,
	ProcessorType,
	type StripeBillingPlan,
	type StripeBillingPlanResult,
	type StripeBillingStage,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { evaluateStripeBillingPlan } from "./actionBuilders/evaluateStripeBillingPlan";
import { executeStripeBillingPlan } from "./execute/executeStripeBillingPlan";

export const stripeBillingProvider: BillingProvider = {
	type: ProcessorType.Stripe,

	async evaluateBillingPlan(params): Promise<StripeBillingPlan> {
		const { ctx, billingContext, autumnBillingPlan, checkoutMode } = params as {
			ctx: AutumnContext;
			billingContext: BillingContext;
			autumnBillingPlan: AutumnBillingPlan;
			checkoutMode?: CheckoutMode;
		};

		return evaluateStripeBillingPlan({
			ctx,
			billingContext,
			autumnBillingPlan,
			checkoutMode,
		});
	},

	async executeBillingPlan(params): Promise<StripeBillingPlanResult> {
		const { ctx, billingContext, billingPlan, resumeAfter } = params as {
			ctx: AutumnContext;
			billingContext: BillingContext;
			billingPlan: BillingPlan;
			resumeAfter?: StripeBillingStage;
		};

		return executeStripeBillingPlan({
			ctx,
			billingPlan,
			billingContext,
			resumeAfter,
		});
	},
};

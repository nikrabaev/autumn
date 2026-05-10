import {
	type AutumnBillingPlan,
	type BillingContext,
	type BillingProvider,
	type CheckoutMode,
	type PaddleBillingPlan,
	type PaddleBillingPlanResult,
	ProcessorType,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { evaluatePaddleBillingPlan } from "./actionBuilders/evaluatePaddleBillingPlan";
import { executePaddleBillingPlan } from "./execute/executePaddleBillingPlan";

export const paddleBillingProvider: BillingProvider = {
	type: ProcessorType.Paddle,

	async evaluateBillingPlan(params): Promise<PaddleBillingPlan> {
		const { ctx, billingContext, autumnBillingPlan, checkoutMode } = params as {
			ctx: AutumnContext;
			billingContext: BillingContext;
			autumnBillingPlan: AutumnBillingPlan;
			checkoutMode?: CheckoutMode;
		};

		return evaluatePaddleBillingPlan({
			ctx,
			billingContext,
			autumnBillingPlan,
			checkoutMode,
		});
	},

	async executeBillingPlan(params): Promise<PaddleBillingPlanResult> {
		const { ctx, billingContext, billingPlan } = params as {
			ctx: AutumnContext;
			billingContext: BillingContext;
			billingPlan: {
				stripe?: PaddleBillingPlan;
				paddle?: PaddleBillingPlan;
				autumn: AutumnBillingPlan;
			};
		};

		return executePaddleBillingPlan({
			ctx,
			billingPlan,
			billingContext,
		});
	},
};

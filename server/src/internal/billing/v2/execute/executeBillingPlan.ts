import {
	type BillingContext,
	type BillingPlan,
	type BillingResult,
	ProcessorType,
	type ProviderBillingPlanResult,
	type StripeBillingPlanResult,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { checkoutSessionLock } from "@/internal/billing/v2/actions/locks/checkoutSessionLock/checkoutSessionLock";
import { executeAutumnBillingPlan } from "@/internal/billing/v2/execute/executeAutumnBillingPlan";
import {
	getOrgProviderType,
	getProvider,
} from "@/internal/billing/v2/providers/providerRegistry";
import { billingPlanToSendProductsUpdated } from "@/internal/billing/v2/workflows/sendProductsUpdated/billingPlanToSendProductsUpdated";
import { workflows } from "@/queue/workflows";

export const executeBillingPlan = async ({
	ctx,
	billingContext,
	billingPlan,
	checkoutLockParamsHash,
}: {
	ctx: AutumnContext;
	billingContext: BillingContext;
	billingPlan: BillingPlan;
	checkoutLockParamsHash?: string;
}): Promise<BillingResult> => {
	const providerType = getOrgProviderType({ organization: ctx.org });

	if (providerType === ProcessorType.Paddle) {
		const providerResult: ProviderBillingPlanResult =
			billingContext.skipBillingChanges
				? {}
				: ((await getProvider({ type: providerType }).executeBillingPlan({
						ctx,
						billingPlan,
						billingContext,
					})) as ProviderBillingPlanResult);

		// Paddle deferred-on-webhook: don't run executeAutumnBillingPlan here.
		// Task 5's webhook handlers will land the rows when the buyer pays.
		if (providerResult.deferred) {
			return { stripe: {}, provider: providerResult };
		}

		// Free plan / no-billing path: nothing was deferred, run the autumn plan
		// so the customer_products + entitlement rows land immediately.
		await executeAutumnBillingPlan({
			ctx,
			autumnBillingPlan: billingPlan.autumn,
		});

		await billingPlanToSendProductsUpdated({
			ctx,
			autumnBillingPlan: billingPlan.autumn,
			billingContext,
		});

		return { stripe: {}, provider: providerResult };
	}

	// --- Stripe path (unchanged) ---
	const stripeBillingResult: StripeBillingPlanResult =
		billingContext.skipBillingChanges
			? {}
			: ((await getProvider({ type: providerType }).executeBillingPlan({
					ctx,
					billingPlan,
					billingContext,
				})) as StripeBillingPlanResult);

	if (stripeBillingResult.deferred) {
		// Store line items even when deferred — invoice already exists in DB
		if (
			stripeBillingResult.autumnInvoice &&
			stripeBillingResult.stripeInvoice
		) {
			await workflows.triggerStoreInvoiceLineItems({
				orgId: ctx.org.id,
				env: ctx.env,
				stripeInvoiceId: stripeBillingResult.stripeInvoice.id,
				autumnInvoiceId: stripeBillingResult.autumnInvoice.id,
				billingLineItems: billingPlan.autumn.lineItems,
			});
		}

		if (checkoutLockParamsHash && stripeBillingResult.stripeCheckoutSession) {
			await checkoutSessionLock.set({
				ctx,
				customerId:
					billingContext.fullCustomer.id ??
					billingContext.fullCustomer.internal_id,
				data: {
					paramsHash: checkoutLockParamsHash,
					checkoutSessionUrl:
						stripeBillingResult.stripeCheckoutSession.url ?? "",
					checkoutSessionId: stripeBillingResult.stripeCheckoutSession.id ?? "",
				},
			});
		}

		return {
			stripe: stripeBillingResult,
		};
	}

	await executeAutumnBillingPlan({
		ctx,
		autumnBillingPlan: billingPlan.autumn,
		stripeInvoice: stripeBillingResult.stripeInvoice,
		stripeInvoiceItems: stripeBillingResult.stripeInvoiceItems,
		autumnInvoice: stripeBillingResult.autumnInvoice,
	});

	// Queue webhooks after Autumn billing plan is executed
	await billingPlanToSendProductsUpdated({
		ctx,
		autumnBillingPlan: billingPlan.autumn,
		billingContext,
	});

	return { stripe: stripeBillingResult };
};

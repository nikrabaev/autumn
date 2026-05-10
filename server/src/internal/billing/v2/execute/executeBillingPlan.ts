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

		// Always land the autumn rows. The Paddle path stamps the transaction id
		// onto each insertCustomerProducts row (via addPaddleTransactionIdToBillingPlan
		// inside executePaddleBillingPlan), so the subscription.created webhook
		// handler can correlate by processor.id == transactionId and refine the
		// row to processor.id = subscriptionId once the buyer pays.
		//
		// NOTE: this means the cusProduct is visible to the customer immediately
		// at attach time — before payment. That mirrors the autumn behaviour for
		// Stripe deferred attaches today and keeps the demo flow working. A
		// stricter "scheduled until paid" status is a follow-up.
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

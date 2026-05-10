import type {
	BillingContext,
	BillingResult,
	PaddleCheckoutResponse,
} from "@autumn/shared";
import {
	type BillingResponse,
	checkoutToUrl,
	stripeToAtmnAmount,
} from "@autumn/shared";
import type { Transaction } from "@paddle/paddle-node-sdk";

/**
 * Build the optional paddle_checkout payload from the provider result.
 * Returns undefined if the result is not a Paddle transaction.
 */
const buildPaddleCheckout = ({
	billingContext,
	billingResult,
}: {
	billingContext: BillingContext;
	billingResult: BillingResult;
}): PaddleCheckoutResponse | undefined => {
	const providerResult = billingResult.provider as
		| { paddleTransaction?: Transaction }
		| undefined;
	const paddleTransaction = providerResult?.paddleTransaction;
	if (!paddleTransaction) return undefined;

	const items = (paddleTransaction.items ?? []).map((item) => {
		const flat = item as unknown as {
			priceId?: string;
			price?: { id?: string };
			quantity?: number;
		};
		const priceId = flat.price?.id ?? flat.priceId ?? "";
		return {
			price_id: priceId,
			quantity: flat.quantity ?? 1,
		};
	});

	const email =
		(paddleTransaction as { customer?: { email?: string } }).customer?.email ??
		billingContext.fullCustomer.email ??
		"";

	return {
		transaction_id: paddleTransaction.id,
		items,
		customer: { email },
	};
};

export const billingResultToResponse = ({
	billingContext,
	billingResult,
}: {
	billingContext: BillingContext;
	billingResult: BillingResult;
}): BillingResponse => {
	const { fullCustomer } = billingContext;

	const customerId = fullCustomer.id ?? fullCustomer.internal_id;

	const stripeInvoice = billingResult.stripe.stripeInvoice;
	const stripeCheckoutSession = billingResult.stripe.stripeCheckoutSession;
	const autumnCheckout = billingResult.autumn?.checkout;
	const paddleCheckoutUrl = (
		billingResult.provider as { checkoutUrl?: string } | undefined
	)?.checkoutUrl;

	// Canonical resolution order:
	// 1. Autumn-hosted checkout (free path)
	// 2. provider.checkoutUrl (Paddle hosted-checkout URL)
	// 3. stripeCheckoutSession.url (Stripe Checkout session)
	// 4. Stripe invoice hosted_invoice_url
	// 5. null
	const paymentUrl = autumnCheckout
		? checkoutToUrl({
				action: autumnCheckout.action,
				checkoutId: autumnCheckout.id,
			})
		: paddleCheckoutUrl
			? paddleCheckoutUrl
			: stripeCheckoutSession?.url
				? stripeCheckoutSession.url
				: stripeInvoice?.status === "open" && stripeInvoice.hosted_invoice_url
					? stripeInvoice.hosted_invoice_url
					: null;

	const paddleCheckout = buildPaddleCheckout({ billingContext, billingResult });

	return {
		customer_id: customerId,
		entity_id: fullCustomer.entity?.id ?? undefined,
		invoice: stripeInvoice
			? {
					status: stripeInvoice.status,
					stripe_id: stripeInvoice.id,
					total: stripeToAtmnAmount({
						amount: stripeInvoice.total,
						currency: stripeInvoice.currency,
					}),
					currency: stripeInvoice.currency,
					hosted_invoice_url: stripeInvoice.hosted_invoice_url ?? null,
				}
			: undefined,
		payment_url: paymentUrl,
		required_action: billingResult.stripe.requiredAction,
		paddle_checkout: paddleCheckout,
	} satisfies BillingResponse;
};

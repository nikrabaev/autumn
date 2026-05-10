import {
	type AutumnBillingPlan,
	type BillingContext,
	ErrCode,
	type PaddleCheckoutAction,
	RecaseError,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

// NOTE: v1 contract — every Paddle catalog price maps to quantity: 1.
// Variable usage / metered overage is modeled separately on the Autumn side
// and reconciled via subscription update + invoice items, not via the initial
// transaction line items. Keep this in sync with executePaddleCheckoutAction.
export const buildPaddleCheckoutAction = ({
	ctx,
	billingContext,
	autumnBillingPlan,
}: {
	ctx: AutumnContext;
	billingContext: BillingContext;
	autumnBillingPlan: AutumnBillingPlan;
}): PaddleCheckoutAction | undefined => {
	const { insertCustomerProducts } = autumnBillingPlan;

	if (insertCustomerProducts.length === 0) return undefined;

	const items: PaddleCheckoutAction["items"] = [];

	for (const customerProduct of insertCustomerProducts) {
		for (const price of customerProduct.fullProduct.prices) {
			const paddlePriceId = (price.config as { paddle_price_id?: string })
				.paddle_price_id;

			if (!paddlePriceId) {
				throw new RecaseError({
					message: `Missing Paddle price ID for autumn price ${price.id} on product ${customerProduct.fullProduct.id}. Set config.paddle_price_id on the price.`,
					code: ErrCode.InvalidInputs,
					statusCode: 400,
				});
			}

			items.push({ priceId: paddlePriceId, quantity: 1 });
		}
	}

	if (items.length === 0) return undefined;

	const providerContext = billingContext.providerContext as
		| { paddleCustomer?: { id: string } }
		| undefined;
	const customerId = providerContext?.paddleCustomer?.id;

	if (!customerId) {
		throw new RecaseError({
			message:
				"Paddle customer not initialized for this autumn customer. Run setup before attach.",
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}

	return {
		type: "checkout",
		customerId,
		items,
		collectionMode: "automatic",
		returnUrl: billingContext.successUrl,
	};
};

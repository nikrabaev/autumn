import type {
	AutumnBillingPlan,
	BillingContext,
	PaddleCheckoutAction,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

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
			if (!paddlePriceId) continue;

			items.push({
				priceId: paddlePriceId,
				quantity: 1,
			});
		}
	}

	if (items.length === 0) return undefined;

	// Get the Paddle customer ID from the provider context
	const providerContext = billingContext.providerContext as
		| { paddleCustomer?: { id: string } }
		| undefined;
	const customerId = providerContext?.paddleCustomer?.id ?? "";

	return {
		type: "checkout",
		customerId,
		items,
		successUrl: billingContext.successUrl,
	};
};

import type {
	AutumnBillingPlan,
	BillingContext,
	PaddleSubscriptionAction,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const buildPaddleSubscriptionAction = ({
	ctx,
	billingContext,
	autumnBillingPlan,
}: {
	ctx: AutumnContext;
	billingContext: BillingContext;
	autumnBillingPlan: AutumnBillingPlan;
}): PaddleSubscriptionAction | null => {
	const { insertCustomerProducts, deleteCustomerProduct } = autumnBillingPlan;

	// If deleting (canceling), build cancel action
	if (deleteCustomerProduct) {
		const subscriptionId =
			deleteCustomerProduct.customerProduct.subscription_ids?.[0];
		if (!subscriptionId) return null;

		return {
			type: "cancel",
			paddleSubscriptionId: subscriptionId,
			cancelEffectiveFrom: "next_billing_period",
		};
	}

	// If creating new products, build subscription items from their prices
	if (insertCustomerProducts.length > 0) {
		const items: PaddleSubscriptionAction["items"] = [];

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

		if (items.length === 0) return null;

		// Check if there's an existing subscription to update
		const providerContext = billingContext.providerContext as
			| { paddleSubscription?: { id: string } }
			| undefined;
		const existingSubscriptionId = providerContext?.paddleSubscription?.id;

		if (existingSubscriptionId) {
			return {
				type: "update",
				paddleSubscriptionId: existingSubscriptionId,
				items,
				prorationBillingMode: "prorated_immediately",
			};
		}

		return {
			type: "create",
			items,
		};
	}

	return null;
};

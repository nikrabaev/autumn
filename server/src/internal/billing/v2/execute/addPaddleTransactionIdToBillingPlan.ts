import { type AutumnBillingPlan, ProcessorType } from "@autumn/shared";

/**
 * Stamps the Paddle transaction ID onto every customer_product row that's about
 * to be inserted, so the Paddle webhook handlers (Task 5) can correlate
 * `transaction.completed` / `subscription.created` events back to the row.
 *
 * Stripe writes subscription IDs into `subscription_ids[]`; Paddle's pre-checkout
 * handle is the transaction ID, which doesn't have a dedicated column — store it
 * on `customer_products.processor`.
 */
export const addPaddleTransactionIdToBillingPlan = ({
	autumnBillingPlan,
	paddleTransactionId,
}: {
	autumnBillingPlan: AutumnBillingPlan;
	paddleTransactionId: string;
}) => {
	for (const customerProduct of autumnBillingPlan.insertCustomerProducts) {
		customerProduct.processor = {
			type: ProcessorType.Paddle,
			id: paddleTransactionId,
		};
	}
};

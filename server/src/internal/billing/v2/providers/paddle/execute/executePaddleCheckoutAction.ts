import type {
	PaddleBillingPlanResult,
	PaddleCheckoutAction,
} from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const executePaddleCheckoutAction = async ({
	ctx,
	paddleClient,
	checkoutAction,
}: {
	ctx: AutumnContext;
	paddleClient: Paddle;
	checkoutAction: PaddleCheckoutAction;
}): Promise<PaddleBillingPlanResult> => {
	// In Paddle, checkout is done via creating a transaction
	// The transaction returns a checkout.url that the customer is redirected to
	const transaction = await paddleClient.transactions.create({
		customerId: checkoutAction.customerId || undefined,
		items: checkoutAction.items.map((item) => ({
			priceId: item.priceId,
			quantity: item.quantity,
		})),
		discountId: checkoutAction.discountId || undefined,
	});

	const checkoutUrl = (transaction as { checkout?: { url?: string } })?.checkout
		?.url;

	return {
		deferred: true,
		paddleTransaction: transaction,
		providerInvoiceId: transaction.id,
		checkoutUrl: checkoutUrl ?? undefined,
	};
};

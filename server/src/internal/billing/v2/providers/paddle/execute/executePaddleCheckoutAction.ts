import {
	ErrCode,
	type PaddleBillingPlanResult,
	type PaddleCheckoutAction,
	ProcessorType,
	RecaseError,
} from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import { createPaddleTransaction } from "@/external/paddle/transactions/operations/createPaddleTransaction";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

// Paddle generates `transaction.checkout.url` only when collectionMode is
// `automatic`. We lock the action builder to "automatic" so callers always get
// a hosted URL back.
//
// Idempotency note: every call creates a fresh Paddle transaction. Re-running
// attach for an in-flight pending checkout intentionally produces a new URL.
// Webhook-side dedup belongs in Task 5.
export const executePaddleCheckoutAction = async ({
	ctx,
	paddleClient,
	checkoutAction,
}: {
	ctx: AutumnContext;
	paddleClient: Paddle;
	checkoutAction: PaddleCheckoutAction;
}): Promise<PaddleBillingPlanResult> => {
	const { logger } = ctx;

	const params = {
		customerId: checkoutAction.customerId,
		items: checkoutAction.items.map(({ priceId, quantity }) => ({
			priceId,
			quantity,
		})),
		collectionMode: checkoutAction.collectionMode,
		...(checkoutAction.returnUrl
			? { checkout: { url: checkoutAction.returnUrl } }
			: {}),
		...(checkoutAction.discountId
			? { discountId: checkoutAction.discountId }
			: {}),
	};

	const transaction = await createPaddleTransaction({ paddleClient, params });

	const checkoutUrl = (transaction as { checkout?: { url?: string | null } })
		?.checkout?.url;

	if (!checkoutUrl) {
		throw new RecaseError({
			message: `Paddle did not return a checkout url for transaction ${transaction.id}.`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}

	logger.info(
		`Paddle transaction ${transaction.id} created; checkout url issued`,
	);

	return {
		_providerType: ProcessorType.Paddle,
		deferred: true,
		paddleTransaction: transaction,
		providerInvoiceId: transaction.id,
		checkoutUrl,
	};
};

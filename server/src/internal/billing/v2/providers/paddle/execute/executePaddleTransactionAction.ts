import type {
	PaddleBillingPlanResult,
	PaddleTransactionAction,
} from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const executePaddleTransactionAction = async ({
	ctx,
	paddleClient,
	transactionAction,
}: {
	ctx: AutumnContext;
	paddleClient: Paddle;
	transactionAction: PaddleTransactionAction;
}): Promise<PaddleBillingPlanResult> => {
	const transaction = await paddleClient.transactions.create({
		customerId: transactionAction.customerId,
		items: transactionAction.items.map((item) => ({
			priceId: item.priceId,
			quantity: item.quantity,
		})),
		collectionMode: transactionAction.collectionMode ?? "automatic",
	});

	return {
		paddleTransaction: transaction,
		providerInvoiceId: transaction.id,
	};
};

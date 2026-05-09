import type { Transaction } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const handlePaddleTransactionPaid = async ({
	ctx,
	transaction,
}: {
	ctx: AutumnContext;
	transaction: Transaction;
}) => {
	ctx.logger.info(`Paddle transaction paid: ${transaction.id}`);

	// TODO: Implement transaction paid handler
	// - Update invoice status
	// - Trigger post-payment workflows
};

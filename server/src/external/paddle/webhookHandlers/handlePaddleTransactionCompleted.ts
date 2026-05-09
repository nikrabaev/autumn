import type { Transaction } from "@paddle/paddle-node-sdk";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const handlePaddleTransactionCompleted = async ({
	ctx,
	transaction,
}: {
	ctx: AutumnContext;
	transaction: Transaction;
}) => {
	ctx.logger.info(`Paddle transaction completed: ${transaction.id}`);

	// TODO: Implement transaction completed handler
	// - Upsert invoice record
	// - Execute deferred billing plans if applicable
};

import { InvoiceStatus, ProcessorType } from "@autumn/shared";
import type { TransactionNotification } from "@paddle/paddle-node-sdk";
import { sql } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { upsertPaddleInvoice } from "./_helpers/upsertPaddleInvoice";

export const handlePaddleTransactionCompleted = async ({
	ctx,
	transaction,
}: {
	ctx: AutumnContext;
	transaction: TransactionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(`Paddle transaction.completed: txn=${transaction.id}`);

	if (!transaction.customerId) {
		logger.warn("transaction.completed without customerId; skipping");
		return;
	}

	const customerId = transaction.customerId;
	const customer = await db.query.customers.findFirst({
		where: (c) =>
			sql`${c.processor}->>'id' = ${customerId} AND ${c.processor}->>'type' = ${ProcessorType.Paddle}`,
	});
	if (!customer) {
		logger.warn(
			`transaction.completed: no autumn customer for paddle ${transaction.customerId}; skipping`,
		);
		return;
	}

	await upsertPaddleInvoice({
		db,
		internalCustomerId: customer.internal_id,
		transaction,
		status: InvoiceStatus.Open,
	});
};

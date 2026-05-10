import {
	type InsertInvoice,
	invoices,
	InvoiceStatus,
	ProcessorType,
} from "@autumn/shared";
import type { TransactionNotification } from "@paddle/paddle-node-sdk";
import { eq } from "drizzle-orm";
import type { DrizzleCli } from "@/db/initDrizzle.js";
import { generateId } from "@/utils/genUtils";

/**
 * Idempotently writes a single autumn invoices row keyed by provider_id.
 * Both transaction.completed and transaction.paid funnel through here.
 */
export const upsertPaddleInvoice = async ({
	db,
	internalCustomerId,
	transaction,
	status,
}: {
	db: DrizzleCli;
	internalCustomerId: string;
	transaction: TransactionNotification;
	status: InvoiceStatus;
}): Promise<void> => {
	const totalMinorUnits = Number(transaction.details?.totals?.total ?? "0");
	const currency = (transaction.currencyCode ?? "usd").toLowerCase();

	const existing = await db.query.invoices.findFirst({
		where: eq(invoices.provider_id, transaction.id),
	});

	if (existing) {
		await db
			.update(invoices)
			.set({
				status,
				total: totalMinorUnits,
				amount_paid:
					status === InvoiceStatus.Paid
						? totalMinorUnits
						: existing.amount_paid,
				hosted_invoice_url:
					transaction.checkout?.url ?? existing.hosted_invoice_url,
			})
			.where(eq(invoices.id, existing.id));
		return;
	}

	const insert: InsertInvoice = {
		id: generateId("inv"),
		internal_customer_id: internalCustomerId,
		stripe_id: transaction.id, // legacy unique column; reuse the paddle txn id
		processor_type: ProcessorType.Paddle,
		provider_id: transaction.id,
		status,
		total: totalMinorUnits,
		amount_paid: status === InvoiceStatus.Paid ? totalMinorUnits : null,
		currency,
		hosted_invoice_url: transaction.checkout?.url ?? null,
		discounts: [],
		items: [],
		product_ids: [],
		internal_product_ids: [],
	};
	await db.insert(invoices).values(insert);
};

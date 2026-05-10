import {
	type Customer as AutumnCustomer,
	ErrCode,
	ProcessorType,
	RecaseError,
} from "@autumn/shared";
import type {
	Paddle,
	Customer as PaddleCustomer,
} from "@paddle/paddle-node-sdk";
import { createPaddleClient } from "@/external/paddle/paddleClient";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { CusService } from "@/internal/customers/CusService";

/**
 * Find an existing Paddle customer for the autumn customer (search by email),
 * or create one. Persists the resulting Paddle customer ID on
 * `customers.processor` and mutates the in-memory `customer` for callers.
 * Idempotent: a no-op when a Paddle ID is already stored.
 *
 * `paddleClient` is injectable so tests can pass a fake without globally
 * mocking the paddleClient module (which leaks into other test files).
 */
export const findOrCreatePaddleCustomer = async ({
	ctx,
	customer,
	paddleClient,
}: {
	ctx: AutumnContext;
	customer: AutumnCustomer;
	paddleClient?: Paddle;
}): Promise<{ id: string }> => {
	const { logger } = ctx;

	if (
		customer.processor?.id &&
		customer.processor.type === ProcessorType.Paddle
	) {
		return { id: customer.processor.id };
	}

	const email = customer.email;
	if (!email) {
		throw new RecaseError({
			message:
				"Cannot find or create Paddle customer: autumn customer has no email",
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}

	const client =
		paddleClient ??
		createPaddleClient({
			organization: ctx.org,
			env: ctx.env,
		});

	// 1. Search by email
	const collection = client.customers.list({ email: [email] });
	const firstPage = await collection.next();
	const existing = firstPage[0];

	let paddleCustomer: { id: string };
	if (existing) {
		logger.info(
			`Found existing Paddle customer ${existing.id} for autumn customer ${customer.id ?? customer.internal_id}`,
		);
		paddleCustomer = { id: existing.id };
	} else {
		logger.info(
			`Creating new Paddle customer for autumn customer ${customer.id ?? customer.internal_id}`,
		);
		try {
			const created = (await client.customers.create({
				email,
				name: customer.name ?? undefined,
			})) as PaddleCustomer;
			paddleCustomer = { id: created.id };
		} catch (err) {
			const apiErr = err as {
				code?: string;
				detail?: string;
				type?: string;
				errors?: Array<{ field?: string; message?: string }>;
				documentationUrl?: string;
			};
			logger.error(
				`Paddle customers.create failed for email=${email}: code=${apiErr.code} type=${apiErr.type} detail=${apiErr.detail} fieldErrors=${JSON.stringify(apiErr.errors)} docs=${apiErr.documentationUrl}`,
			);
			throw err;
		}
	}

	// 2. Persist on autumn customer
	await CusService.update({
		ctx,
		idOrInternalId: customer.id || customer.internal_id,
		update: {
			processor: {
				id: paddleCustomer.id,
				type: ProcessorType.Paddle,
			},
		},
	});

	customer.processor = {
		id: paddleCustomer.id,
		type: ProcessorType.Paddle,
	};

	return paddleCustomer;
};

import type { FullCustomer } from "@autumn/shared";
import type { Customer, Paddle } from "@paddle/paddle-node-sdk";
import { findOrCreatePaddleCustomer } from "@/external/paddle/customers/operations/findOrCreatePaddleCustomer";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const fetchPaddleCustomerForBilling = async ({
	ctx,
	fullCustomer,
	paddleClient,
}: {
	ctx: AutumnContext;
	fullCustomer: FullCustomer;
	paddleClient: Paddle;
}): Promise<Pick<Customer, "id"> | null> => {
	const { id } = await findOrCreatePaddleCustomer({
		ctx,
		customer: fullCustomer,
	});
	// Note: we cannot construct a full Paddle SDK Customer instance here without
	// fetching it; downstream consumers only need the ID. Cast keeps the
	// PaddleBillingContext type satisfied.
	return { id } as Pick<Customer, "id">;
};

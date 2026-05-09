import type { FullCustomer, PaddleBillingContext } from "@autumn/shared";
import { ProcessorType } from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import { createPaddleClient } from "@/external/paddle/paddleClient";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { fetchPaddleCustomerForBilling } from "./fetchPaddleCustomerForBilling";
import { fetchPaddleSubscriptionForBilling } from "./fetchPaddleSubscriptionForBilling";

export const setupPaddleBillingContext = async ({
	ctx,
	fullCustomer,
	paddleClient: injectedPaddleClient,
}: {
	ctx: AutumnContext;
	fullCustomer: FullCustomer;
	paddleClient?: Paddle;
}): Promise<PaddleBillingContext> => {
	const paddleClient =
		injectedPaddleClient ??
		createPaddleClient({
			organization: ctx.org,
			env: ctx.env,
		});

	const paddleCustomer = await fetchPaddleCustomerForBilling({
		ctx,
		fullCustomer,
		paddleClient,
	});

	const paddleSubscription = await fetchPaddleSubscriptionForBilling({
		ctx,
		paddleClient,
	});

	return {
		_providerType: ProcessorType.Paddle,
		paddleCustomer: paddleCustomer ?? undefined,
		paddleSubscription: paddleSubscription ?? undefined,
	};
};

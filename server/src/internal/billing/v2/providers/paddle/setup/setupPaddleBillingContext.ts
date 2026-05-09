import type { PaddleBillingContext } from "@autumn/shared";
import { ProcessorType } from "@autumn/shared";
import { createPaddleClient } from "@/external/paddle/paddleClient";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { fetchPaddleCustomerForBilling } from "./fetchPaddleCustomerForBilling";
import { fetchPaddleSubscriptionForBilling } from "./fetchPaddleSubscriptionForBilling";

export const setupPaddleBillingContext = async ({
	ctx,
}: {
	ctx: AutumnContext;
}): Promise<PaddleBillingContext> => {
	const paddleClient = createPaddleClient({
		organization: ctx.org,
		env: ctx.env,
	});

	const paddleCustomer = await fetchPaddleCustomerForBilling({
		ctx,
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

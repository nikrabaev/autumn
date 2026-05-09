import type { Customer, Discount, Subscription } from "@paddle/paddle-node-sdk";
import type { ProviderBillingContext } from "../provider/providerTypes";

export interface PaddleBillingContext extends ProviderBillingContext {
	paddleCustomer?: Customer;
	paddleSubscription?: Subscription;
	paddleDiscount?: Discount;
}

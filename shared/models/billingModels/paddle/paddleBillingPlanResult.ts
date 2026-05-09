import type { Invoice } from "@autumn/shared";
import type { Subscription, Transaction } from "@paddle/paddle-node-sdk";
import type { ProviderBillingPlanResult } from "../provider/providerTypes";

export interface PaddleBillingPlanResult extends ProviderBillingPlanResult {
	paddleTransaction?: Transaction;
	paddleSubscription?: Subscription;
	checkoutUrl?: string;
	autumnInvoice?: Invoice;
}

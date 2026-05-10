import type { Invoice } from "@autumn/shared";
import type { Subscription, Transaction } from "@paddle/paddle-node-sdk";
import type { ProcessorType } from "../../genModels/genEnums";
import type { ProviderBillingPlanResult } from "../provider/providerTypes";

export interface PaddleBillingPlanResult extends ProviderBillingPlanResult {
	_providerType?: typeof ProcessorType.Paddle;
	paddleTransaction?: Transaction;
	paddleSubscription?: Subscription;
	checkoutUrl?: string;
	autumnInvoice?: Invoice;
}

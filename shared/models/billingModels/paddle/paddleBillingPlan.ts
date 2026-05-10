import type { ProviderBillingPlan } from "../provider/providerTypes";

export interface PaddleSubscriptionAction {
	type: "create" | "update" | "cancel";
	paddleSubscriptionId?: string;
	items?: Array<{
		priceId: string;
		quantity: number;
	}>;
	prorationBillingMode?: string;
	cancelEffectiveFrom?: string;
}

export interface PaddleTransactionAction {
	type: "create";
	customerId: string;
	items: Array<{
		priceId: string;
		quantity: number;
	}>;
	collectionMode?: "automatic" | "manual";
}

export interface PaddleCheckoutAction {
	type: "checkout";
	customerId: string;
	items: Array<{
		priceId: string;
		quantity: number;
	}>;
	collectionMode: "automatic" | "manual";
	returnUrl?: string;
	discountId?: string;
}

export interface PaddleBillingPlan extends ProviderBillingPlan {
	_providerType: typeof import("../../genModels/genEnums").ProcessorType.Paddle;
	subscriptionAction?: PaddleSubscriptionAction;
	transactionAction?: PaddleTransactionAction;
	checkoutAction?: PaddleCheckoutAction;
}

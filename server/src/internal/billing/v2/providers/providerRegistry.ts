import type { Organization } from "@autumn/shared";
import { type BillingProvider, ProcessorType } from "@autumn/shared";
import { paddleBillingProvider } from "./paddle/paddleBillingProvider";
import { stripeBillingProvider } from "./stripe/stripeBillingProvider";

const providerRegistry = new Map<ProcessorType, BillingProvider>();

export const registerProvider = ({
	provider,
}: {
	provider: BillingProvider;
}) => {
	providerRegistry.set(provider.type, provider);
};

export const getProvider = ({
	type,
}: {
	type: ProcessorType;
}): BillingProvider => {
	const provider = providerRegistry.get(type);
	if (!provider)
		throw new Error(`No billing provider registered for type: ${type}`);
	return provider;
};

export const getOrgProviderType = ({
	organization,
}: {
	organization: Organization;
}): ProcessorType => {
	if (organization.billing_provider === ProcessorType.Paddle)
		return ProcessorType.Paddle;

	return ProcessorType.Stripe;
};

// Auto-register providers
registerProvider({ provider: stripeBillingProvider });
registerProvider({ provider: paddleBillingProvider });

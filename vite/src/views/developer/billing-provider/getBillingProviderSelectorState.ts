import type { FrontendOrg } from "@autumn/shared";

export type BillingProvider = "stripe" | "paddle";

export type BillingProviderOption = {
	value: BillingProvider;
	label: string;
	connected: boolean;
};

export type BillingProviderSelectorState = {
	/**
	 * The provider currently considered active. Mirrors org.billing_provider
	 * verbatim when set; falls back to "stripe" so the trigger always has a
	 * value (matches the runtime fallback in providerRegistry.getOrgProviderType).
	 */
	current: BillingProvider;
	/**
	 * Trigger disabled when no provider is connected (selecting any value would
	 * 400 on POST /v1/organization/billing_provider).
	 */
	disabled: boolean;
	/** Stripe first, then Paddle, each tagged with connection status. */
	options: BillingProviderOption[];
	/** One-line guidance for the empty / partial-connection states; null when both are connected. */
	hint: string | null;
};

const PROVIDER_LABELS: Record<BillingProvider, string> = {
	stripe: "Stripe",
	paddle: "Paddle",
};

export const getBillingProviderSelectorState = ({
	org,
}: {
	org: FrontendOrg;
}): BillingProviderSelectorState => {
	const current: BillingProvider =
		org.billing_provider === "paddle" ? "paddle" : "stripe";

	const options: BillingProviderOption[] = [
		{
			value: "stripe",
			label: PROVIDER_LABELS.stripe,
			connected: org.stripe_connected ?? false,
		},
		{
			value: "paddle",
			label: PROVIDER_LABELS.paddle,
			connected: org.paddle_connected ?? false,
		},
	];

	const connectedCount = options.filter((o) => o.connected).length;
	const disabled = connectedCount === 0;

	let hint: string | null = null;
	if (connectedCount === 0) {
		hint = "Configure Stripe or Paddle credentials first.";
	} else if (connectedCount === 1) {
		const missing = options.find((o) => !o.connected);
		if (missing) {
			hint = `Connect ${missing.label} to switch between providers.`;
		}
	}

	return { current, disabled, options, hint };
};

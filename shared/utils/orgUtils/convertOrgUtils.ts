import { AppEnv, type Feature, type SharedContext } from "../../index.js";
import { CusProductStatus } from "../../models/cusProductModels/cusProductEnums.js";
import { ProcessorType } from "../../models/genModels/genEnums.js";
import type { Organization } from "../../models/orgModels/orgTable.js";

export const orgToInStatuses = ({ org }: { org: Organization }) => {
	if (org.config.include_past_due) {
		return [CusProductStatus.Active, CusProductStatus.PastDue];
	}
	return [CusProductStatus.Active];
};

export const orgToCurrency = ({ org }: { org: Organization }) => {
	return org.default_currency || "usd";
};

export const orgToReturnUrl = ({
	org,
	env,
}: {
	org: Organization;
	env: AppEnv;
}) => {
	const fallback = "https://useautumn.com";

	if (org.billing_provider === "paddle") {
		if (env === AppEnv.Sandbox) {
			return org.paddle_config?.sandbox_success_url || fallback;
		}
		return org.paddle_config?.success_url || fallback;
	}

	if (env === AppEnv.Sandbox) {
		return org.stripe_config?.sandbox_success_url || fallback;
	}
	return org.stripe_config?.success_url || fallback;
};

export const orgDefaultAppliesToEntities = ({
	ctx,
}: {
	ctx: SharedContext;
}) => {
	return ctx.org.config.default_applies_to_entities;
};

export const orgDisableStripeWrites = ({ ctx }: { ctx: SharedContext }) => {
	// If the org is configured to use a non-Stripe billing provider (e.g. Paddle),
	// disable Stripe writes regardless of env. Without this, attach/update flows
	// would call createStripeCli on Paddle-only orgs and fail.
	if (ctx.org.billing_provider === ProcessorType.Paddle) {
		return true;
	}
	if (ctx.env === AppEnv.Sandbox) {
		return false;
	}
	return ctx.org.config.disable_stripe_writes;
};

export const orgPersistFreeOverage = ({ org }: { org: Organization }) => {
	return org.config.persist_free_overage ?? false;
};

export const orgToFeaturesByOrgEnv = ({
	org,
	env,
	features,
}: {
	org: Organization;
	env: AppEnv;
	features: Feature[];
}) => {
	return {
		[`${org.id}:${env}`]: features,
	};
};
export const shouldForwardCustomerMetadata = ({
	org,
}: {
	org: Organization;
}) => {
	return org.config.forward_customer_metadata;
};

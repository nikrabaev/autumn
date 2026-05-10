import {
	type AppEnv,
	type Organization,
	ProcessorType,
	type ProductItem,
} from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import { createPaddleClient } from "../paddleClient.js";
import { validatePaddlePriceId } from "./validatePaddlePriceId.js";

/**
 * Pick the Paddle price ID the current env should validate for an item.
 * In sandbox: prefer sandbox_paddle_price_id, fall back to paddle_price_id.
 * In live: paddle_price_id only.
 */
const pickPaddleIdForEnv = ({
	priceConfig,
	env,
}: {
	priceConfig: unknown;
	env: AppEnv;
}): string | undefined => {
	if (!priceConfig || typeof priceConfig !== "object") return undefined;
	const config = priceConfig as {
		paddle_price_id?: string | null;
		sandbox_paddle_price_id?: string | null;
	};
	if (env === ("sandbox" as AppEnv)) {
		return (
			config.sandbox_paddle_price_id || config.paddle_price_id || undefined
		);
	}
	return config.paddle_price_id || undefined;
};

const describeItem = ({ item }: { item: ProductItem }): string => {
	if (item.feature_id) return item.feature_id;
	return "base price";
};

/**
 * Validate every paddle_price_id present on the items against the org's Paddle account.
 * No-op when the org isn't using Paddle as its billing provider.
 */
export const validatePaddlePriceIdsForItems = async ({
	organization,
	env,
	items,
	buildPaddleClient = (args) => createPaddleClient(args),
}: {
	organization: Organization;
	env: AppEnv;
	items: ProductItem[];
	buildPaddleClient?: (args: {
		organization: Organization;
		env: AppEnv;
	}) => Paddle;
}): Promise<void> => {
	if (organization.billing_provider !== ProcessorType.Paddle) return;
	if (!items || items.length === 0) return;

	const checks: Array<{ priceId: string; itemDescription: string }> = [];
	for (const item of items) {
		const priceId = pickPaddleIdForEnv({
			priceConfig: item.price_config,
			env,
		});
		if (!priceId) continue;
		checks.push({
			priceId,
			itemDescription: describeItem({ item }),
		});
	}

	if (checks.length === 0) return;

	const paddleClient = buildPaddleClient({ organization, env });

	for (const check of checks) {
		await validatePaddlePriceId({
			priceId: check.priceId,
			itemDescription: check.itemDescription,
			paddleClient,
		});
	}
};

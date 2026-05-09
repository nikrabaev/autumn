import {
	ErrCode,
	organizations,
	ProcessorType,
	RecaseError,
	Scopes,
} from "@autumn/shared";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import { createRoute } from "@/honoMiddlewares/routeHandler.js";

const BillingProviderEnum = z.enum([
	ProcessorType.Stripe,
	ProcessorType.Paddle,
]);

/**
 * Set the active billing provider for the org. Only providers that are already
 * connected (have credentials saved) may be selected.
 */
export const handleSetBillingProvider = createRoute({
	scopes: [Scopes.Organisation.Write],
	body: z.object({
		provider: BillingProviderEnum,
	}),
	handler: async (c) => {
		const ctx = c.get("ctx");
		const { provider } = c.req.valid("json");

		const isConnected =
			provider === ProcessorType.Stripe
				? ctx.org.stripe_connected
				: provider === ProcessorType.Paddle
					? ctx.org.paddle_connected
					: false;

		if (!isConnected) {
			throw new RecaseError({
				message: `Cannot set billing provider to "${provider}" — it is not connected. Configure credentials first.`,
				code: ErrCode.InvalidRequest,
				statusCode: 400,
			});
		}

		await ctx.db
			.update(organizations)
			.set({ billing_provider: provider })
			.where(eq(organizations.id, ctx.org.id));

		return c.json({ success: true, billing_provider: provider });
	},
});

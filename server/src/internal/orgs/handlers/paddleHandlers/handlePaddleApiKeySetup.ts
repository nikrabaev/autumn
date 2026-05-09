import type { PaddleProcessorConfig } from "@autumn/shared";
import { ErrCode, organizations, RecaseError, Scopes } from "@autumn/shared";
import { Environment, Paddle } from "@paddle/paddle-node-sdk";
import { eq } from "drizzle-orm";
import { createRoute } from "@/honoMiddlewares/routeHandler";

const validatePaddleKey = async ({
	apiKey,
	environment,
	label,
}: {
	apiKey: string;
	environment: Environment;
	label: string;
}) => {
	try {
		const paddleClient = new Paddle(apiKey, { environment });
		await paddleClient.products.list();
	} catch {
		throw new RecaseError({
			message: `Invalid Paddle ${label} API key - could not authenticate`,
			code: ErrCode.InvalidRequest,
			statusCode: 400,
		});
	}
};

export const handlePaddleApiKeySetup = createRoute({
	scopes: [Scopes.Organisation.Write],
	handler: async (c) => {
		const ctx = c.get("ctx");
		const body = (await c.req.json()) as Partial<PaddleProcessorConfig>;

		const existing = (ctx.org.paddle_config ??
			{}) as Partial<PaddleProcessorConfig>;

		const merged: PaddleProcessorConfig = {
			api_key: body.api_key ?? existing.api_key ?? "",
			sandbox_api_key: body.sandbox_api_key ?? existing.sandbox_api_key,
			webhook_secret: body.webhook_secret ?? existing.webhook_secret ?? "",
			sandbox_webhook_secret:
				body.sandbox_webhook_secret ?? existing.sandbox_webhook_secret,
			success_url: body.success_url ?? existing.success_url,
			sandbox_success_url:
				body.sandbox_success_url ?? existing.sandbox_success_url,
		};

		// Validate only the keys that actually changed in this request,
		// each against the environment it belongs to.
		if (body.api_key && body.api_key !== existing.api_key) {
			await validatePaddleKey({
				apiKey: body.api_key,
				environment: Environment.production,
				label: "live",
			});
		}
		if (
			body.sandbox_api_key &&
			body.sandbox_api_key !== existing.sandbox_api_key
		) {
			await validatePaddleKey({
				apiKey: body.sandbox_api_key,
				environment: Environment.sandbox,
				label: "sandbox",
			});
		}

		const liveReady = Boolean(merged.api_key) && Boolean(merged.webhook_secret);
		const sandboxReady =
			Boolean(merged.sandbox_api_key) && Boolean(merged.sandbox_webhook_secret);

		if (!liveReady && !sandboxReady) {
			throw new RecaseError({
				message:
					"Paddle requires both an API key and a webhook secret (live or sandbox)",
				code: ErrCode.InvalidRequest,
				statusCode: 400,
			});
		}

		await ctx.db
			.update(organizations)
			.set({
				paddle_config: merged,
				paddle_connected: liveReady || sandboxReady,
				billing_provider: "paddle",
			})
			.where(eq(organizations.id, ctx.org.id));

		return c.json({
			success: true,
			message: "Paddle configured successfully",
		});
	},
});

import type { PaddleProcessorConfig } from "@autumn/shared";
import { Scopes } from "@autumn/shared";
import { createRoute } from "@/honoMiddlewares/routeHandler";

export const handleGetPaddleConfig = createRoute({
	scopes: [Scopes.Organisation.Read],
	handler: async (c) => {
		const ctx = c.get("ctx");

		const paddleConfig = ctx.org.paddle_config as
			| PaddleProcessorConfig
			| undefined;

		if (!paddleConfig) {
			return c.json({
				connected: false,
			});
		}

		// Return sanitized config (mask API keys; never return raw secrets)
		return c.json({
			connected: ctx.org.paddle_connected ?? false,
			has_api_key: Boolean(paddleConfig.api_key),
			has_sandbox_api_key: Boolean(paddleConfig.sandbox_api_key),
			has_webhook_secret: Boolean(paddleConfig.webhook_secret),
			has_sandbox_webhook_secret: Boolean(paddleConfig.sandbox_webhook_secret),
			has_client_token: Boolean(paddleConfig.paddle_client_token),
			has_sandbox_client_token: Boolean(
				paddleConfig.sandbox_paddle_client_token,
			),
		});
	},
});

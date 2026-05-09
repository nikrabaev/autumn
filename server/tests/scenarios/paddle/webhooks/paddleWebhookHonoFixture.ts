import type { Organization } from "@autumn/shared";
import { Hono } from "hono";
import { errorMiddleware } from "@/honoMiddlewares/errorMiddleware";
import type { HonoEnv } from "@/honoUtils/HonoEnv";

/**
 * Build an isolated Hono app for testing the Paddle webhook router.
 *
 * - Skips `baseMiddleware` (which requires a live DB) and instead injects a
 *   minimal `ctx` with logger + dummy fields.
 * - Mounts the real `paddleWebhookRouter` so we exercise the actual route.
 * - Wires `errorMiddleware` so thrown RecaseErrors become JSON responses.
 *
 * Callers must `mock.module(...)` the OrgService import in the router's
 * dependency tree (see signature.test.ts) before importing
 * `paddleWebhookRouter`.
 */
export const buildPaddleWebhookTestApp = async () => {
	// Lazy import so callers can mock.module first.
	const { paddleWebhookRouter } = await import(
		"@/external/paddle/paddleWebhookRouter"
	);

	const app = new Hono<HonoEnv>();

	// Inject a stub ctx — sufficient for what the webhook handler reads.
	app.use("*", async (c, next) => {
		const logs: Array<{ level: string; message: string }> = [];
		(c as any).set("ctx", {
			logger: {
				info: (message: string) => logs.push({ level: "info", message }),
				warn: (message: string) => logs.push({ level: "warn", message }),
				error: (message: string) => logs.push({ level: "error", message }),
				debug: () => {},
			},
			db: undefined,
			env: "sandbox",
		});
		(c as any).set("__logs", logs);
		await next();
	});

	app.route("", paddleWebhookRouter);
	app.onError(errorMiddleware);

	return app;
};

/**
 * Minimal Organization shape that satisfies `getPaddleWebhookSecret`.
 * Only `paddle_config.{webhook_secret,sandbox_webhook_secret}` is read.
 */
export const buildTestOrganization = ({
	id = "org_test_01",
	liveSecret = "pdl_wh_live_test_secret_aaaaaaaaaaaaaaaa",
	sandboxSecret = "pdl_wh_sbx_test_secret_bbbbbbbbbbbbbbbb",
}: {
	id?: string;
	liveSecret?: string;
	sandboxSecret?: string;
} = {}): Organization =>
	({
		id,
		slug: "test-org",
		paddle_config: {
			api_key: "pdl_apikey_test",
			sandbox_api_key: "pdl_apikey_sandbox_test",
			webhook_secret: liveSecret,
			sandbox_webhook_secret: sandboxSecret,
		},
	}) as unknown as Organization;

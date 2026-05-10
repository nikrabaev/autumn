import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("initScenario: s.provider paddleConfig overlay", () => {
	test("paddleConfig is merged onto org.paddle_config (sandbox + live)", async () => {
		const { ctx } = await initScenario({
			customerId: "paddle-config-overlay",
			setup: [
				s.provider({
					type: ProcessorType.Paddle,
					paddleConfig: {
						api_key: "pdl_apikey_live_test",
						sandbox_api_key: "pdl_apikey_sandbox_test",
						webhook_secret: "pdl_ntfset_live_test",
						sandbox_webhook_secret: "pdl_ntfset_sandbox_test",
						paddle_client_token: "test_pubtoken_live",
						sandbox_paddle_client_token: "test_pubtoken_sandbox",
					},
				}),
			],
			actions: [],
		});

		const config = ctx.org.paddle_config as Record<string, string | undefined>;
		expect(config.api_key).toBe("pdl_apikey_live_test");
		expect(config.sandbox_api_key).toBe("pdl_apikey_sandbox_test");
		expect(config.webhook_secret).toBe("pdl_ntfset_live_test");
		expect(config.sandbox_webhook_secret).toBe("pdl_ntfset_sandbox_test");
		expect(config.paddle_client_token).toBe("test_pubtoken_live");
		expect(config.sandbox_paddle_client_token).toBe("test_pubtoken_sandbox");
	});

	test("omitting paddleConfig leaves the seeded org with default config (regression guard)", async () => {
		const { ctx } = await initScenario({
			customerId: "paddle-config-default",
			setup: [s.provider({ type: ProcessorType.Paddle })],
			actions: [],
		});

		expect(ctx.org.paddle_config).toBeDefined();
	});
});

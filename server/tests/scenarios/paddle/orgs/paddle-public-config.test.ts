import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { AutumnInt } from "@/external/autumn/autumnCli.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/orgs: GET /organization exposes sanitized paddle config", () => {
	test("response includes paddle.client_token and paddle.env; never api_key or webhook_secret", async () => {
		const { ctx } = await initScenario({
			customerId: "paddle-public-config",
			setup: [
				s.provider({
					type: ProcessorType.Paddle,
					paddleConfig: {
						api_key: "pdl_apikey_secret_value",
						sandbox_api_key: "pdl_sandbox_apikey_secret_value",
						webhook_secret: "pdl_ntfset_secret_value",
						sandbox_webhook_secret: "pdl_ntfset_sandbox_secret_value",
						sandbox_paddle_client_token: "test_pubtoken_abc123",
					},
				}),
			],
			actions: [],
		});

		const internalClient = new AutumnInt({ secretKey: ctx.orgSecretKey });
		const orgResponse = (await internalClient.get("/v1/organization")) as {
			processor_configs?: {
				paddle?: {
					connected: boolean;
					env: string;
					client_token: string | null;
				};
			};
		};
		const paddle = orgResponse.processor_configs?.paddle;

		expect(paddle).toBeDefined();
		expect(paddle?.connected).toBe(true);
		expect(paddle?.env).toBe("sandbox");
		expect(paddle?.client_token).toBe("test_pubtoken_abc123");

		// Secret keys MUST NOT leak
		const json = JSON.stringify(orgResponse);
		expect(json).not.toContain("pdl_apikey_secret_value");
		expect(json).not.toContain("pdl_sandbox_apikey_secret_value");
		expect(json).not.toContain("pdl_ntfset_secret_value");
		expect(json).not.toContain("pdl_ntfset_sandbox_secret_value");
	});
});

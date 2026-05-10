import { describe, expect, test } from "bun:test";
import { buildPaddleConfigPayload } from "@/views/developer/configure-paddle/buildPaddleConfigPayload";

describe("buildPaddleConfigPayload", () => {
	test("api_key in live mode returns { api_key }", () => {
		expect(
			buildPaddleConfigPayload({
				field: "api_key",
				isLive: true,
				value: "pdl_live_abc",
			}),
		).toEqual({ api_key: "pdl_live_abc" });
	});

	test("api_key in sandbox mode returns { sandbox_api_key }", () => {
		expect(
			buildPaddleConfigPayload({
				field: "api_key",
				isLive: false,
				value: "pdl_sandbox_abc",
			}),
		).toEqual({ sandbox_api_key: "pdl_sandbox_abc" });
	});

	test("webhook_secret in live mode returns { webhook_secret }", () => {
		expect(
			buildPaddleConfigPayload({
				field: "webhook_secret",
				isLive: true,
				value: "pdl_ntfset_live",
			}),
		).toEqual({ webhook_secret: "pdl_ntfset_live" });
	});

	test("webhook_secret in sandbox mode returns { sandbox_webhook_secret }", () => {
		expect(
			buildPaddleConfigPayload({
				field: "webhook_secret",
				isLive: false,
				value: "pdl_ntfset_sandbox",
			}),
		).toEqual({ sandbox_webhook_secret: "pdl_ntfset_sandbox" });
	});

	test("client_token in live mode returns { paddle_client_token }", () => {
		expect(
			buildPaddleConfigPayload({
				field: "client_token",
				isLive: true,
				value: "live_pubtoken_xyz",
			}),
		).toEqual({ paddle_client_token: "live_pubtoken_xyz" });
	});

	test("client_token in sandbox mode returns { sandbox_paddle_client_token }", () => {
		expect(
			buildPaddleConfigPayload({
				field: "client_token",
				isLive: false,
				value: "test_pubtoken_xyz",
			}),
		).toEqual({ sandbox_paddle_client_token: "test_pubtoken_xyz" });
	});
});

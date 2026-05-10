import { describe, expect, test } from "bun:test";
import { Paddle, Webhooks } from "@paddle/paddle-node-sdk";
import { paddleSign } from "@tests/helpers/paddleSign";

// Instantiating the Paddle client wires up NodeRuntime so the Webhooks
// validator can resolve a crypto provider.
new Paddle("paddle-node-sdk-not-used-for-validation-only");

describe("paddleSign helper", () => {
	const SECRET = "pdl_ntfset_test_abcdef0123456789";

	test("produces signature that paddle SDK validates", async () => {
		const body = JSON.stringify({
			event_id: "evt_01",
			event_type: "subscription.created",
			data: { id: "sub_01" },
		});
		const tsSeconds = Math.floor(Date.now() / 1000);

		const signature = paddleSign({ body, secret: SECRET, tsSeconds });

		// Sanity: format is `ts=<int>;h1=<hex>`
		expect(signature).toMatch(/^ts=\d+;h1=[a-f0-9]{64}$/);

		// Round-trip through the real SDK validator
		const valid = await new Webhooks().isSignatureValid(body, SECRET, signature);
		expect(valid).toBe(true);
	});

	test("rejects when body is mutated", async () => {
		const body = JSON.stringify({ event_id: "evt_01" });
		const tsSeconds = Math.floor(Date.now() / 1000);
		const signature = paddleSign({ body, secret: SECRET, tsSeconds });

		const tampered = body.replace("evt_01", "evt_02");
		const valid = await new Webhooks().isSignatureValid(
			tampered,
			SECRET,
			signature,
		);
		expect(valid).toBe(false);
	});

	test("defaults tsSeconds to now when omitted", async () => {
		const body = JSON.stringify({ event_id: "evt_01" });
		const signature = paddleSign({ body, secret: SECRET });
		const valid = await new Webhooks().isSignatureValid(body, SECRET, signature);
		expect(valid).toBe(true);
	});
});

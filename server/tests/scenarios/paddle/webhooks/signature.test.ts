import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { paddleSign } from "@tests/helpers/paddleSign";
import { buildSubscriptionCreatedRawBody } from "./paddleWebhookBodyFixture";
import {
	buildPaddleWebhookTestApp,
	buildTestOrganization,
} from "./paddleWebhookHonoFixture";

const ORG_ID = "org_test_01";
const SANDBOX_SECRET = "pdl_wh_sbx_test_secret_bbbbbbbbbbbbbbbb";
const LIVE_SECRET = "pdl_wh_live_test_secret_aaaaaaaaaaaaaaaa";

const subscriptionCreatedSpy = mock(async () => {});

const setupMocks = ({
	organization,
}: {
	organization: ReturnType<typeof buildTestOrganization> | null;
}) => {
	mock.module("@/internal/orgs/OrgService", () => ({
		OrgService: {
			getWithFeatures: async () =>
				organization ? { org: organization, features: [] } : null,
		},
	}));

	subscriptionCreatedSpy.mockClear();
	mock.module(
		"@/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated",
		() => ({
			handlePaddleSubscriptionCreated: subscriptionCreatedSpy,
		}),
	);
};

const postWebhook = async ({
	app,
	rawBody,
	signatureHeader,
	env = "sandbox",
}: {
	app: Awaited<ReturnType<typeof buildPaddleWebhookTestApp>>;
	rawBody: string;
	signatureHeader: string | null;
	env?: "sandbox" | "live";
}) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (signatureHeader !== null) headers["Paddle-Signature"] = signatureHeader;
	return app.request(`/webhooks/paddle/${ORG_ID}/${env}`, {
		method: "POST",
		headers,
		body: rawBody,
	});
};

describe("paddle/webhooks/signature: signature verification", () => {
	beforeEach(() => {
		setupMocks({ organization: buildTestOrganization() });
	});

	afterEach(() => {
		mock.restore();
	});

	test("valid signature → 200 and handler invoked with parsed event", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody({
			notificationId: "ntf_valid_01",
		});
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: SANDBOX_SECRET,
		});

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader,
			env: "sandbox",
		});

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ received: true });
		expect(subscriptionCreatedSpy).toHaveBeenCalledTimes(1);
		const callArgs = subscriptionCreatedSpy.mock.calls[0]?.[0] as {
			subscription: { id: string };
		};
		expect(callArgs.subscription.id).toBe("sub_test_01");
	});

	test("forged signature → 401 and handler NOT invoked", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: "wrong_secret_xxxxxxxxxxxxxxxxxxxx",
		});

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader,
			env: "sandbox",
		});

		expect(response.status).toBe(401);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("failed_to_verify_secret_key");
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});

	test("missing Paddle-Signature header → 400", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader: null,
			env: "sandbox",
		});

		expect(response.status).toBe(400);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("invalid_inputs");
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});

	test("malformed Paddle-Signature (no ts=) → 400", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader: "h1=deadbeef",
			env: "sandbox",
		});

		expect(response.status).toBe(400);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("invalid_inputs");
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});

	test("malformed Paddle-Signature (no h1=) → 400", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader: `ts=${Math.floor(Date.now() / 1000)}`,
			env: "sandbox",
		});

		expect(response.status).toBe(400);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("invalid_inputs");
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});

	test("signature signed with live secret on sandbox endpoint → 401", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();
		// Sign with the LIVE secret but post to /sandbox — the router should
		// resolve the SANDBOX secret and reject the mismatch.
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: LIVE_SECRET,
		});

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader,
			env: "sandbox",
		});

		expect(response.status).toBe(401);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("failed_to_verify_secret_key");
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});

	test("env=live uses the live webhook secret", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: LIVE_SECRET,
		});

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader,
			env: "live",
		});

		expect(response.status).toBe(200);
		expect(subscriptionCreatedSpy).toHaveBeenCalledTimes(1);
	});

	test("unknown orgId → 404 (org not found)", async () => {
		setupMocks({ organization: null });
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: SANDBOX_SECRET,
		});

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader,
			env: "sandbox",
		});

		expect(response.status).toBe(404);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("org_not_found");
	});
});

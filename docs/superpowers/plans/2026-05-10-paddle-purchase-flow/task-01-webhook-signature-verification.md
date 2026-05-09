# Paddle Webhook Signature Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `// TODO: Verify webhook signature` stub in `paddleWebhookRouter.ts` with real HMAC-SHA256 signature verification using the Paddle SDK's `Webhooks.unmarshal()` method, gated by per-org+env webhook secrets, with structured error handling and a comprehensive test suite.

**Architecture:** The router resolves `org` from the `:orgId` URL param, looks up the per-env webhook secret via the existing `getPaddleWebhookSecret()` helper, then calls `paddle.webhooks.unmarshal(rawBody, secret, signatureHeader)` to atomically (a) verify the `Paddle-Signature` HMAC and (b) parse the body into a typed `EventEntity`. Errors map to `RecaseError` instances thrown to Hono's `errorMiddleware`, which serializes them as JSON. Tests use a lightweight in-process Hono app mounted with the router (mirroring `tests/unit/webhooks/stripe-webhook-early-ack.test.ts`) and a small fixture helper that signs known bodies with a test secret using the same HMAC scheme the SDK validates.

**Tech Stack:**
- Server: Bun, Hono, `@paddle/paddle-node-sdk@^3.6.1` (uses `Webhooks.unmarshal` + `WebhooksValidator.isValidSignature` internally)
- Errors: `RecaseError` from `@autumn/shared` → `errorMiddleware` (`server/src/honoMiddlewares/errorMiddleware.ts`)
- Test runner: `bun test` (config: `server/bunfig.toml`, integration preload: `server/tests/setup-integration-tests.ts`)

**Branch:** `nikrabaev/paddle-support-rebased`. Commit small + often.

---

## Decisions locked in

1. **SDK method:** `paddle.webhooks.unmarshal(requestBody, secretKey, signature)`. Source: `node_modules/.bun/@paddle+paddle-node-sdk@3.6.1/.../notifications/helpers/webhooks.d.ts`:
   ```ts
   export declare class Webhooks {
       unmarshal(requestBody: string, secretKey: string, signature: string): Promise<EventEntity>;
       isSignatureValid(requestBody: string, secretKey: string, signature: string): Promise<boolean>;
   }
   ```
   On signature mismatch, `unmarshal` throws `Error('[Paddle] Webhook signature verification failed')`. On a missing/malformed `Paddle-Signature` header, the inner `WebhooksValidator.extractHeader` throws `Error('[Paddle] Invalid webhook signature')`. We translate these into typed `RecaseError`s.

2. **Header name:** `Paddle-Signature` (Hono header lookup is case-insensitive; we use the canonical capitalization). Format: `ts=<unix-seconds>;h1=<hex-hmac>` (verified in `webhooks-validator.js`).

3. **Error mapping (uses existing `ErrCode` values from `shared/enums/ErrCode.ts` — no new codes added in this task):**
   | Failure | Status | `code` |
   |---|---|---|
   | Missing `Paddle-Signature` header | 400 | `ErrCode.InvalidInputs` |
   | Malformed header (no `ts=` or no `h1=`) | 400 | `ErrCode.InvalidInputs` |
   | Body is not valid JSON (would be caught after a valid signature only — sanity guard) | 400 | `ErrCode.InvalidInputs` |
   | Signature mismatch / wrong secret | 401 | `ErrCode.FailedToVerifySecretKey` |
   | Org not found for `:orgId` | 404 | `ErrCode.OrgNotFound` (already thrown by `OrgService.getWithFeatures`) |
   | Org has no `paddle_config` | 500 | `InternalError` `code: "paddle_not_configured"` |

   Rationale: there is no `Unauthorized` code in the enum. `FailedToVerifySecretKey` is the closest existing semantic (used today for API-key auth). We deliberately reuse rather than mint a new code so the parent task is not blocked on enum-additions discussion.

4. **Replay-window pragma:** the SDK enforces a 5-second skew limit (`MAX_VALID_TIME_DIFFERENCE = 5` in `webhooks-validator.js`). For tests we generate signatures with a fresh `Date.now()`-based timestamp at the moment of dispatch, so this window is satisfied without monkey-patching the clock. **Do not** record a fixture and re-use it across runs; it will fail the time check. The plan's test helper signs on demand.

5. **Raw-body capture:** Hono caches request body bytes. `baseMiddleware` already calls `c.req.json()` on POST/HEAD-skipping routes (`baseMiddleware.ts:54-56`), and the existing Paddle handler then calls `await c.req.text()` on line 14 — this works because Hono replays the cached bytes. We keep this exact pattern (`const rawBody = await c.req.text();`) in the new code. **Do not** replace with `c.req.raw.text()` — the cached path is correct and matches the Stripe legacy seeder middleware pattern (`stripeLegacySeederMiddleware.ts:53`).

6. **Logging discipline:** Log only `event.eventType`, `event.notificationId` (post-verification), `org.id`, `env`, and the failure reason on errors. **Never** log `rawBody`, `signatureHeader`, or `webhookSecret`.

---

## File Structure

**Create:**
- `server/src/external/paddle/paddleWebhookSignature.ts` — single-purpose helper exporting `verifyPaddleWebhook({ rawBody, signatureHeader, organization, env })` returning `Promise<EventEntity>`. Throws typed `RecaseError`/`InternalError`.
- `server/tests/helpers/paddleSign.ts` — pure HMAC-signing helper exporting `paddleSign({ body, secret, tsSeconds? }) => string`. Reused by Task 5 (webhook handlers) and Task 7 (e2e). No DB, no SDK calls.
- `server/tests/scenarios/paddle/webhooks/paddleWebhookBodyFixture.ts` — body-shape helpers (`buildSubscriptionCreatedRawBody`, etc.) only — no signing logic.
- `server/tests/scenarios/paddle/webhooks/paddleWebhookHonoFixture.ts` — builds an in-process Hono app pre-wired with `baseMiddleware`, `errorMiddleware`, and the router under test. Stub-injects an `org` lookup so tests don't hit Postgres.
- `server/tests/scenarios/paddle/webhooks/signature.test.ts` — the six test cases.

**Modify:**
- `server/src/external/paddle/paddleWebhookRouter.ts` — replace TODO comment with a call to `verifyPaddleWebhook(...)`, switch event extraction to use the typed `EventEntity` returned by the SDK (no more `JSON.parse`).

**Read-only references (do not modify):**
- `server/src/external/paddle/paddleClient.ts` (`getPaddleWebhookSecret`)
- `server/src/external/stripe/webhookMiddlewares/stripeLegacySeederMiddleware.ts` (parallel pattern)
- `server/src/honoMiddlewares/errorMiddleware.ts` (error → JSON serializer)
- `server/src/internal/orgs/OrgService.ts` (`getWithFeatures`)
- `node_modules/.bun/@paddle+paddle-node-sdk@3.6.1/.../notifications/helpers/{webhooks,webhooks-validator}.{js,d.ts}` (exact API surface)

---

## Task 1: Test helpers for signing webhook bodies

Two pure helpers, no DB, no Hono. The signing helper lives at `server/tests/helpers/paddleSign.ts` so Tasks 5 and 7 can reuse the same HMAC logic without duplicating it. The body-shape helper lives next to the signature tests.

**Files:**
- Create: `server/tests/helpers/paddleSign.ts`
- Create: `server/tests/scenarios/paddle/webhooks/paddleWebhookBodyFixture.ts`
- Test: (these files are test helpers; verified indirectly by Task 4's tests passing)

- [ ] **Step 1: Create directories**

```bash
mkdir -p /Users/nikrabaev/Work/personal/autumn/server/tests/helpers
mkdir -p /Users/nikrabaev/Work/personal/autumn/server/tests/scenarios/paddle/webhooks
```

- [ ] **Step 2: Write the signing helper**

Write `server/tests/helpers/paddleSign.ts`:

```ts
import { createHmac } from "node:crypto";

/**
 * Reproduce Paddle's `Paddle-Signature` HMAC for fixture webhook bodies.
 * Format matches @paddle/paddle-node-sdk's WebhooksValidator: `ts=<unix_s>;h1=<hex>`.
 * Secret is the per-org webhook secret (sandbox or live) returned by getPaddleWebhookSecret.
 *
 * Payload signed: `${tsSeconds}:${body}` with hex-encoded HMAC.
 * `tsSeconds` defaults to "now" so the SDK's 5-second skew window passes.
 */
export const paddleSign = ({
	body,
	secret,
	tsSeconds = Math.floor(Date.now() / 1000),
}: {
	body: string;
	secret: string;
	tsSeconds?: number;
}): string => {
	const payload = `${tsSeconds}:${body}`;
	const h1 = createHmac("sha256", secret).update(payload).digest("hex");
	return `ts=${tsSeconds};h1=${h1}`;
};
```

- [ ] **Step 3: Write the body-shape fixture helper**

Write `server/tests/scenarios/paddle/webhooks/paddleWebhookBodyFixture.ts`:

```ts
/**
 * Minimal valid Paddle subscription.created event body, JSON-serialized.
 * Only fields the SDK's `fromJson` switch reads are required; the rest of
 * the entity is permissive. Tests only assert the eventType/notificationId.
 */
export const buildSubscriptionCreatedRawBody = ({
	notificationId = "ntf_test_01",
	subscriptionId = "sub_test_01",
	customerId = "ctm_test_01",
	occurredAt = new Date().toISOString(),
}: {
	notificationId?: string;
	subscriptionId?: string;
	customerId?: string;
	occurredAt?: string;
} = {}): string =>
	JSON.stringify({
		event_id: "evt_test_01",
		event_type: "subscription.created",
		occurred_at: occurredAt,
		notification_id: notificationId,
		data: {
			id: subscriptionId,
			customer_id: customerId,
			status: "active",
			items: [],
			currency_code: "USD",
			collection_mode: "automatic",
			created_at: occurredAt,
			updated_at: occurredAt,
		},
	});
```

- [ ] **Step 4: Commit**

```bash
git add server/tests/helpers/paddleSign.ts server/tests/scenarios/paddle/webhooks/paddleWebhookBodyFixture.ts
git commit -m "test(paddle): add paddleSign helper and webhook body fixture"
```

---

## Task 2: Test fixture for an in-process Hono app

Builds a Hono app that mounts only `baseMiddleware`, `errorMiddleware`, and the (existing) `paddleWebhookRouter`, with the org lookup mocked. This lets the signature tests run hermetically.

**Files:**
- Create: `server/tests/scenarios/paddle/webhooks/paddleWebhookHonoFixture.ts`

- [ ] **Step 1: Inspect what the router currently imports for org resolution**

Re-read `server/src/external/paddle/paddleWebhookRouter.ts` (lines 12-25 today) and confirm: it does **not** yet call `OrgService` — that's part of Task 3's router edit. The fixture must therefore expose a way for tests to inject the org. We'll do this by stubbing `OrgService.getWithFeatures` at the module level using `mock.module` from `bun:test`.

- [ ] **Step 2: Write the Hono test fixture**

Write `server/tests/scenarios/paddle/webhooks/paddleWebhookHonoFixture.ts`:

```ts
import type { Organization } from "@autumn/shared";
import { Hono } from "hono";
import type { HonoEnv } from "@/honoUtils/HonoEnv";
import { errorMiddleware } from "@/honoMiddlewares/errorMiddleware";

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
```

- [ ] **Step 3: Commit**

```bash
git add server/tests/scenarios/paddle/webhooks/paddleWebhookHonoFixture.ts
git commit -m "test(paddle): add Hono app fixture for webhook router tests"
```

---

## Task 3: TDD — write the failing signature test suite

Six test cases against the existing (un-fixed) router. They will fail, then guide the implementation in Task 4.

**Files:**
- Create: `server/tests/scenarios/paddle/webhooks/signature.test.ts`

- [ ] **Step 1: Write the failing test file**

Write `server/tests/scenarios/paddle/webhooks/signature.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { paddleSign } from "@tests/helpers/paddleSign";
import {
	buildPaddleWebhookTestApp,
	buildTestOrganization,
} from "./paddleWebhookHonoFixture";
import { buildSubscriptionCreatedRawBody } from "./paddleWebhookBodyFixture";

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
```

- [ ] **Step 2: Run the test suite to verify all tests fail**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/signature.test.ts
```

Expected: most tests fail — current router accepts unsigned/forged webhooks (`expected 401, got 200`), the missing-header test passes only by accident (handler runs anyway), etc. The point is **establishing the failing baseline**.

If the file fails to even load (import error), fix the imports/types before continuing — but do **not** make implementation changes yet.

- [ ] **Step 3: Commit (failing tests are the spec)**

```bash
git add server/tests/scenarios/paddle/webhooks/signature.test.ts
git commit -m "test(paddle): add failing signature verification tests"
```

---

## Task 4: Implement the `verifyPaddleWebhook` helper

The signature-verification logic in one place, dependency-injected with org + env so it can be tested independently of Hono.

**Files:**
- Create: `server/src/external/paddle/paddleWebhookSignature.ts`

- [ ] **Step 1: Read the SDK's exact behavior one more time**

Re-read `node_modules/.bun/@paddle+paddle-node-sdk@3.6.1/node_modules/@paddle/paddle-node-sdk/dist/esm/notifications/helpers/{webhooks-validator,webhooks}.js`. Confirm:
- `unmarshal` throws `Error('[Paddle] Webhook signature verification failed')` when HMAC mismatches **or** when the timestamp is older than 5 seconds.
- `extractHeader` throws `Error('[Paddle] Invalid webhook signature')` when the header is missing `ts=` or `h1=`.
- `unmarshal` returns an `EventEntity` (a tagged union with `eventType`, `data`, etc.).

These are the two error strings we discriminate on.

- [ ] **Step 2: Write the helper**

Write `server/src/external/paddle/paddleWebhookSignature.ts`:

```ts
import {
	type AppEnv,
	ErrCode,
	InternalError,
	type Organization,
	RecaseError,
} from "@autumn/shared";
import {
	type EventEntity,
	Webhooks,
} from "@paddle/paddle-node-sdk";
import { getPaddleWebhookSecret } from "./paddleClient";

const PADDLE_SIGNATURE_HEADER_NAME = "Paddle-Signature";

const SDK_INVALID_HEADER_MESSAGE = "[Paddle] Invalid webhook signature";
const SDK_VERIFICATION_FAILED_MESSAGE =
	"[Paddle] Webhook signature verification failed";

/**
 * Verify a Paddle webhook and return the parsed event.
 *
 * Throws:
 *   - RecaseError(400, InvalidInputs) — missing or malformed signature header
 *   - RecaseError(401, FailedToVerifySecretKey) — HMAC mismatch / wrong secret /
 *     replay window exceeded
 *   - InternalError(500) — org has no paddle_config (misconfiguration)
 */
export const verifyPaddleWebhook = async ({
	rawBody,
	signatureHeader,
	organization,
	env,
}: {
	rawBody: string;
	signatureHeader: string | null | undefined;
	organization: Organization;
	env: AppEnv;
}): Promise<EventEntity> => {
	if (!signatureHeader) {
		throw new RecaseError({
			message: `Missing ${PADDLE_SIGNATURE_HEADER_NAME} header`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}

	let webhookSecret: string;
	try {
		webhookSecret = getPaddleWebhookSecret({ organization, env });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new InternalError({
			message: `Paddle is not configured for org: ${message}`,
			code: "paddle_not_configured",
			statusCode: 500,
		});
	}

	try {
		return await new Webhooks().unmarshal(
			rawBody,
			webhookSecret,
			signatureHeader,
		);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);

		if (message === SDK_INVALID_HEADER_MESSAGE) {
			throw new RecaseError({
				message: `Malformed ${PADDLE_SIGNATURE_HEADER_NAME} header`,
				code: ErrCode.InvalidInputs,
				statusCode: 400,
			});
		}

		if (message === SDK_VERIFICATION_FAILED_MESSAGE) {
			throw new RecaseError({
				message: "Paddle webhook signature verification failed",
				code: ErrCode.FailedToVerifySecretKey,
				statusCode: 401,
			});
		}

		// Anything else (JSON.parse error inside unmarshal after a valid sig, or
		// SDK upgrade behavior change) — bubble as a 400 invalid input rather
		// than 500, since it's still tied to caller input.
		throw new RecaseError({
			message: `Paddle webhook rejected: ${message}`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}
};
```

- [ ] **Step 3: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep "paddleWebhookSignature\.ts" || echo "no errors in new file"
```

Expected: `no errors in new file`. (The global typecheck has 1500+ unrelated errors per CLAUDE.md — only worry about the new file.)

- [ ] **Step 4: Commit**

```bash
git add server/src/external/paddle/paddleWebhookSignature.ts
git commit -m "feat(paddle): add verifyPaddleWebhook signature helper"
```

---

## Task 5: Wire the helper into `paddleWebhookRouter`

Replace the TODO comment + unsafe `JSON.parse` with the real verification call. Also add the org lookup that's currently absent.

**Files:**
- Modify: `server/src/external/paddle/paddleWebhookRouter.ts`

- [ ] **Step 1: Replace the router body**

Edit `server/src/external/paddle/paddleWebhookRouter.ts`. Replace its **entire contents** with:

```ts
import {
	type AppEnv,
	ErrCode,
	RecaseError,
} from "@autumn/shared";
import { EventName } from "@paddle/paddle-node-sdk";
import { Hono } from "hono";
import type { HonoEnv } from "@/honoUtils/HonoEnv";
import { OrgService } from "@/internal/orgs/OrgService";
import { verifyPaddleWebhook } from "./paddleWebhookSignature";
import { handlePaddleSubscriptionCanceled } from "./webhookHandlers/handlePaddleSubscriptionCanceled";
import { handlePaddleSubscriptionCreated } from "./webhookHandlers/handlePaddleSubscriptionCreated";
import { handlePaddleSubscriptionUpdated } from "./webhookHandlers/handlePaddleSubscriptionUpdated";
import { handlePaddleTransactionCompleted } from "./webhookHandlers/handlePaddleTransactionCompleted";
import { handlePaddleTransactionPaid } from "./webhookHandlers/handlePaddleTransactionPaid";

export const paddleWebhookRouter = new Hono<HonoEnv>();

paddleWebhookRouter.post("/webhooks/paddle/:orgId/:env", async (c) => {
	const ctx = c.get("ctx");
	const { orgId, env } = c.req.param() as { orgId: string; env: AppEnv };

	const orgResult = await OrgService.getWithFeatures({
		db: ctx.db,
		orgId,
		env,
		allowNotFound: true,
	});

	if (!orgResult) {
		throw new RecaseError({
			message: `Organization ${orgId} not found`,
			code: ErrCode.OrgNotFound,
			statusCode: 404,
		});
	}

	const { org: organization } = orgResult;

	// Attach org to ctx so downstream handlers (Task 5 dedup gate, webhook
	// handlers) can read it via `ctx.org` without re-fetching.
	// Convention from baseMiddleware.ts:91 — overwrite ctx with merged shape.
	c.set("ctx", { ...ctx, org: organization });
	const ctxWithOrg = c.get("ctx");

	const rawBody = await c.req.text();
	const signatureHeader = c.req.header("Paddle-Signature") ?? null;

	const event = await verifyPaddleWebhook({
		rawBody,
		signatureHeader,
		organization,
		env,
	});

	ctx.logger.info("Paddle webhook verified", {
		orgId: organization.id,
		env,
		eventType: event.eventType,
		notificationId: event.notificationId,
	});

	switch (event.eventType) {
		case EventName.SubscriptionCreated:
			await handlePaddleSubscriptionCreated({
				ctx: ctxWithOrg,
				subscription: event.data as never,
			});
			break;
		case EventName.SubscriptionUpdated:
			await handlePaddleSubscriptionUpdated({
				ctx: ctxWithOrg,
				subscription: event.data as never,
			});
			break;
		case EventName.SubscriptionCanceled:
			await handlePaddleSubscriptionCanceled({
				ctx: ctxWithOrg,
				subscription: event.data as never,
			});
			break;
		case EventName.TransactionCompleted:
			await handlePaddleTransactionCompleted({
				ctx: ctxWithOrg,
				transaction: event.data as never,
			});
			break;
		case EventName.TransactionPaid:
			await handlePaddleTransactionPaid({
				ctx: ctxWithOrg,
				transaction: event.data as never,
			});
			break;
		default:
			ctx.logger.info("Unhandled Paddle event", {
				eventType: event.eventType,
			});
	}

	return c.json({ received: true });
});
```

Key changes vs. previous version:
- Removed the `JSON.parse(rawBody) as EventNotification` — `verifyPaddleWebhook` now returns a properly-typed `EventEntity` with verified data.
- Added `OrgService.getWithFeatures` to load the org from `:orgId`.
- After org resolution, attached the org to ctx via `c.set("ctx", { ...ctx, org: organization })` so downstream handlers (Task 5 dedup gate, webhook handlers) read `ctx.org` directly without re-fetching. Mirrors the convention in `server/src/honoMiddlewares/baseMiddleware.ts:91`.
- `c.req.header("Paddle-Signature")` for the signature header (case-insensitive lookup; canonical capitalization).
- Replaced raw `c.json({ error }, 400)` early-return with thrown `RecaseError`s — `errorMiddleware` serializes them.
- Logger calls now use structured data (`{orgId, env, eventType, notificationId}`) — never `rawBody`.

- [ ] **Step 2: Run the failing tests from Task 3**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/signature.test.ts
```

Expected: **all 8 tests pass** (the 6 cases listed in the parent task + env=live + unknown-org).

If any fail, do **not** add `.skip()`. Read the failure carefully:
- Status mismatch (e.g. expected 401, got 400) → check the error-code mapping in `paddleWebhookSignature.ts` against the SDK error message constants.
- `mock.module(...)` not taking effect → make sure the test calls `setupMocks` *before* `await buildPaddleWebhookTestApp()` (the fixture's lazy import is the order anchor).
- 500 / "ctx.db is undefined" — the Hono fixture sets `db: undefined` but the router calls `OrgService.getWithFeatures` with it. The mock replaces the whole `OrgService` namespace, so `db` is never read in tests. If you see this, the mock didn't apply.

- [ ] **Step 3: Typecheck the changed router**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep "paddleWebhookRouter\.ts" || echo "no errors in router"
```

Expected: `no errors in router`.

- [ ] **Step 4: Lint the changed files**

```bash
cd /Users/nikrabaev/Work/personal/autumn && bunx biome check --write server/src/external/paddle/paddleWebhookRouter.ts server/src/external/paddle/paddleWebhookSignature.ts server/tests/scenarios/paddle/webhooks/
```

Expected: clean (or auto-fixed). Re-run without `--write` and confirm no remaining errors:

```bash
cd /Users/nikrabaev/Work/personal/autumn && bunx biome check server/src/external/paddle/paddleWebhookRouter.ts server/src/external/paddle/paddleWebhookSignature.ts server/tests/scenarios/paddle/webhooks/
```

- [ ] **Step 5: Commit**

```bash
git add server/src/external/paddle/paddleWebhookRouter.ts
git commit -m "feat(paddle): verify webhook signatures via Paddle SDK

Resolves the org from :orgId, looks up the per-env webhook secret, and
hands off to verifyPaddleWebhook which uses paddle.webhooks.unmarshal.
Forged signatures now return 401, missing/malformed headers return 400,
unknown orgs return 404 — all routed through Hono's errorMiddleware as
typed RecaseError responses."
```

---

## Task 6: Edge cases and final verification

Cover the rough edges that aren't trivial to bake into the six headline tests but matter in production.

**Files:**
- Modify: `server/tests/scenarios/paddle/webhooks/signature.test.ts` (add edge tests)

- [ ] **Step 1: Add a "valid signature, body tampered" test**

Add this test to the bottom of `signature.test.ts` (inside the existing `describe` block, before the closing `});`):

```ts
	test("body tampered after signing → 401", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody({
			notificationId: "ntf_orig",
		});
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: SANDBOX_SECRET,
		});

		// Tamper with the body after signing — even a single char flip should
		// invalidate the HMAC.
		const tamperedBody = rawBody.replace("ntf_orig", "ntf_tampered");

		const response = await postWebhook({
			app,
			rawBody: tamperedBody,
			signatureHeader,
			env: "sandbox",
		});

		expect(response.status).toBe(401);
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});
```

- [ ] **Step 2: Add a "stale timestamp" test**

The SDK rejects timestamps older than 5 seconds. Confirm we surface that as 401:

```ts
	test("stale timestamp (>5s old) → 401", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody();
		const staleTimestamp = Math.floor(Date.now() / 1000) - 60; // 60s old
		const signatureHeader = paddleSign({
			body: rawBody,
			secret: SANDBOX_SECRET,
			tsSeconds: staleTimestamp,
		});

		const response = await postWebhook({
			app,
			rawBody,
			signatureHeader,
			env: "sandbox",
		});

		expect(response.status).toBe(401);
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});
```

- [ ] **Step 2b: Add a "ctx.org is populated for downstream handlers" test**

Confirms the router's `c.set("ctx", { ...ctx, org })` step took effect — by spying on the handler and reading `ctx.org` from its arg.

```ts
	test("after valid signature, downstream handler sees ctx.org populated", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = buildSubscriptionCreatedRawBody({
			notificationId: "ntf_ctx_org_test",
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
		expect(subscriptionCreatedSpy).toHaveBeenCalledTimes(1);
		const callArg = subscriptionCreatedSpy.mock.calls[0]?.[0] as {
			ctx: { org?: { id?: string } };
		};
		expect(callArg.ctx.org?.id).toBe(ORG_ID);
	});
```

- [ ] **Step 3: Add an "unhandled event type" test**

A `customer.created` event has a valid signature but no autumn handler. The router should still return 200 (don't drop the webhook — Paddle would retry forever) and **not** invoke any subscription/transaction handler.

```ts
	test("unhandled event type → 200, no handler called", async () => {
		const app = await buildPaddleWebhookTestApp();
		const rawBody = JSON.stringify({
			event_id: "evt_test_99",
			event_type: "customer.created",
			occurred_at: new Date().toISOString(),
			notification_id: "ntf_test_99",
			data: { id: "ctm_test_99", email: "test@example.com" },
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
		expect(subscriptionCreatedSpy).not.toHaveBeenCalled();
	});
```

- [ ] **Step 4: Run the full signature test file**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/signature.test.ts
```

Expected: 12 tests pass.

- [ ] **Step 5: Run the broader Paddle scenarios to confirm no regression**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/
```

Expected: all paddle tests pass (or, if some pre-existing tests in `attach/` and `checkout/` are unrelated-broken on the rebase branch, only the new `webhooks/` tests should pass and nothing newly broken should appear). If a previously-passing paddle test now fails because of your changes, fix it before continuing.

- [ ] **Step 6: Final lint pass**

```bash
cd /Users/nikrabaev/Work/personal/autumn && bunx biome check server/src/external/paddle/ server/tests/scenarios/paddle/webhooks/
```

Expected: clean.

- [ ] **Step 7: Commit edge cases**

```bash
git add server/tests/scenarios/paddle/webhooks/signature.test.ts
git commit -m "test(paddle): cover tampered body, stale timestamp, unhandled event"
```

---

## Self-review

**1. Spec coverage** (parent plan Task 1 acceptance criteria):

| Acceptance criterion | Covered by |
|---|---|
| Forged signature → 401, no handler invoked | Task 3, "forged signature" test + Task 6, "tampered body" test |
| Real recorded payload → 200, handler invoked with parsed `EventNotification` | Task 3, "valid signature" test (asserts `subscriptionCreatedSpy` called with `subscription.id`) |
| Missing `Paddle-Signature` → 400 | Task 3 |
| Malformed `Paddle-Signature` (no `ts=` / no `h1=`) → 400 | Task 3 (two tests) |
| Live secret on sandbox endpoint → 401 | Task 3 |
| Correct env/secret resolution | Task 3 (sandbox + live tests) |
| Replaces `// TODO` with real verification | Task 5 |
| Uses `getPaddleWebhookSecret` | Task 4 |
| Structured logs, no raw body | Task 5 (`ctx.logger.info("Paddle webhook verified", {orgId, env, eventType, notificationId})`) |

**2. Placeholder scan:** none. Every step contains either explicit code, an explicit shell command with expected output, or a commit. No "add error handling here," no "TBD," no "implement later."

**3. Type/name consistency:**
- `verifyPaddleWebhook` signature is `({rawBody, signatureHeader, organization, env}) => Promise<EventEntity>` — referenced consistently in Task 4 (definition) and Task 5 (call site).
- `paddleSign` signature is `({body, secret, tsSeconds?}) => string` — exported from `server/tests/helpers/paddleSign.ts` and reused by Tasks 5 and 7.
- `buildPaddleWebhookTestApp` returns a Hono app via `await` — every test awaits it.
- `ErrCode.InvalidInputs` (400) and `ErrCode.FailedToVerifySecretKey` (401) — reused consistently; no invented codes.
- `EventEntity` from `@paddle/paddle-node-sdk` — verified in `notifications/helpers/types.d.ts` to be the discriminated union returned by `Webhooks.unmarshal`.

**4. Decisions defended:**
- Reused `ErrCode.FailedToVerifySecretKey` for 401 (no `Unauthorized` exists in the enum) — defended in the Decisions section.
- Skipped a brand-new `paddleWebhookSecret` `ErrCode` — keeps PR small; Task 5 (handlers) can introduce paddle-specific codes if it actually needs them.
- Did not extract a `paddleWebhookSeederMiddleware` mirroring `stripeLegacySeederMiddleware` — Stripe needs that level of plumbing because of Connect + idempotency + sync middlewares. Paddle has only one webhook path; a single inline route is simpler and easier to test. If Task 5 (handlers) grows the request preamble, that task can refactor to a middleware chain at that point.

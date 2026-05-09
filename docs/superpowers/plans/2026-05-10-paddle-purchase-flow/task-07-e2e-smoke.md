# Task 7: End-to-end Paddle smoke test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lock in the Paddle integration with two deliverables — a deterministic Bun integration test that drives `attach` + signed webhook fixtures end-to-end against the real autumn DB, and a manual runbook a human follows once against the live Paddle sandbox.

**Architecture:** The automated test reuses `initScenario` (already paddle-aware) to provision a Paddle org + paid product + customer, mocks `@paddle/paddle-node-sdk` at the module level via `mock.module(...)` so `customers.list/create` and `transactions.create` return fixed values, calls `POST /v1/billing.attach` to assert the checkout URL is wired, then POSTs synthesized webhook bodies signed with the org's sandbox webhook secret to `/webhooks/paddle/:orgId/sandbox`. A signing helper (`paddleSign.ts`) reproduces the exact `ts={n};h1={hex}` Paddle-Signature scheme that `WebhooksValidator` consumes. The runbook covers everything the automated test cannot: real Paddle.js overlay, real sandbox card, real webhook delivery via the localtunnel container.

**Tech Stack:** Bun test runner, Hono `app.request` (or live `http://localhost:8080`), Drizzle, `@paddle/paddle-node-sdk@3.6.1`, `bun:test` `mock.module` API.

---

## File Structure

- `server/tests/helpers/paddleSign.ts` (created in Task 1; **this task only verifies and round-trip-tests it**) — reproduces Paddle's HMAC-SHA256 signing for fixture webhook bodies.
- `server/tests/scenarios/paddle/e2e/full-flow.test.ts` (new) — the deterministic e2e test.
- `server/tests/fixtures/paddle/` (created in Task 5; this plan only **reads** them; if a file is missing, the plan adds inline literals).
- `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md` (new) — human-paced runbook.

Each file has one responsibility; signing helper is exported so other Paddle webhook tests (Task 5) can reuse it without duplicating HMAC logic.

---

## Pre-flight checks

- [ ] **Step 0.1: Confirm Tasks 1–6 are landed**

```bash
git -C /Users/nikrabaev/Work/personal/autumn log --oneline -20
```

Expected: commits for tasks 01–06 are present in the current branch (`nikrabaev/paddle-support-rebased`). If any are missing, stop and resolve before continuing.

- [ ] **Step 0.2: Confirm test runner**

Open `server/package.json` — the integration suite runs as:

```bash
bun test --timeout 0 --preload ./tests/setup-integration-tests.ts
```

(via `npm run test:integration` wrapped by infisical). The new test file lives under `server/tests/scenarios/`, which the integration preset already picks up.

- [ ] **Step 0.3: Confirm signature scheme**

Read `node_modules/.bun/@paddle+paddle-node-sdk@3.6.1/node_modules/@paddle/paddle-node-sdk/dist/cjs/notifications/helpers/webhooks-validator.js`. It expects:

- header `Paddle-Signature: ts={unix_seconds};h1={hex}` (multiple parts separated by `;`)
- HMAC-SHA256, hex digest, secret = the org's webhook secret, payload = `${ts}:${rawBody}` (concatenated with a literal `:`)
- a 5-second freshness window (`MAX_VALID_TIME_DIFFERENCE`) — the test must use `Math.floor(Date.now()/1000)` at signing time

Our helper must produce signatures that satisfy `new Webhooks().isSignatureValid(...)`.

- [ ] **Step 0.4: Confirm mock.module support**

Bun's test runner ships `mock.module(name, factory)` (since Bun 1.1+). Verify:

```bash
bun --version
```

Expected: `>= 1.1.0`. If lower, ask for a Bun upgrade before continuing.

---

## Task A: paddleSign helper — verify and cover

**Why:** Task 1 (executed first per the parent plan's order) lands the `paddleSign` helper at `server/tests/helpers/paddleSign.ts`. This task only adds round-trip coverage against the real Paddle SDK validator, ensuring the helper format remains compatible if Task 1's executor inadvertently changes the signing scheme.

**Files:**
- Verify exists: `server/tests/helpers/paddleSign.ts` (created in Task 1)
- Test: `server/tests/unit/paddle/paddleSign.test.ts`

- [ ] **Step A.0: Confirm Task 1's helper exists**

```bash
ls -la /Users/nikrabaev/Work/personal/autumn/server/tests/helpers/paddleSign.ts
```

Expected: file exists with an exported `paddleSign({body, secret, tsSeconds?}) => string`. If it does not exist, stop and resolve Task 1 before continuing — the helper is owned by Task 1, not this one.

- [ ] **Step A.1: Write the failing test**

Create `server/tests/unit/paddle/paddleSign.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { Webhooks } from "@paddle/paddle-node-sdk";
import { paddleSign } from "@tests/helpers/paddleSign";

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
```

- [ ] **Step A.2: Run the test to verify it passes against Task 1's helper**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/unit/paddle/paddleSign.test.ts
```

Expected: PASS — Task 1 already shipped `paddleSign` with the correct format. If it FAILS with "Cannot find module", Task 1 didn't land; stop and resolve. If it FAILS with a signature-validation mismatch, Task 1's helper drifted from the SDK's expected format — fix the helper rather than working around it here.

- [ ] **Step A.4: Re-run the test (only if Step A.2 needed a fix)**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/unit/paddle/paddleSign.test.ts
```

Expected: 3 tests PASS.

- [ ] **Step A.5: Typecheck the touched files**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "tests/unit/paddle/paddleSign" || echo "clean"
```

Expected: `clean` (no errors in the new test file).

- [ ] **Step A.6: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/tests/unit/paddle/paddleSign.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
test(paddle): round-trip cover paddleSign against Paddle SDK validator

Adds unit coverage that exercises Task 1's paddleSign helper through
the real @paddle/paddle-node-sdk Webhooks validator so any drift in
the HMAC format is caught before the e2e suite runs.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task B: Locate the attach response shape

**Why:** The e2e test asserts `payment_url` (snake_case in the API response per `billingResultToResponse.ts`). Lock in the field name so the test does not drift.

- [ ] **Step B.1: Confirm the response key**

Read `server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts` lines 35–53. The response uses `payment_url` (snake_case), not `paymentUrl`. The test below uses `payment_url`.

- [ ] **Step B.2: Confirm the autumnV1 client passes through**

Search for `payment_url` in `server/src/external/autumn/autumnCli.ts` to confirm `autumnV1.billing.attach` returns the body verbatim:

```bash
grep -n "payment_url\|billing.attach\|/billing/attach\|/v1/billing/attach" /Users/nikrabaev/Work/personal/autumn/server/src/external/autumn/autumnCli.ts
```

Expected: at minimum a method that POSTs to `/v1/billing/attach` and returns the parsed JSON body. (No code change needed in this task — record the finding in the test comment.)

---

## Task C: Failing e2e test skeleton

**Files:**
- Create: `server/tests/scenarios/paddle/e2e/full-flow.test.ts`

- [ ] **Step C.1: Add a stub test that always fails**

Create the directory and file. This locks in placement before we wire up any logic.

```bash
mkdir -p /Users/nikrabaev/Work/personal/autumn/server/tests/scenarios/paddle/e2e
```

`server/tests/scenarios/paddle/e2e/full-flow.test.ts`:

```ts
import { describe, test } from "bun:test";

describe("paddle/e2e: full attach -> webhook -> active flow", () => {
	test.todo("attach returns Paddle checkout URL", () => {});
	test.todo("subscription.created activates customer_product", () => {});
	test.todo("transaction.completed creates invoice", () => {});
	test.todo("re-delivered subscription.created is idempotent", () => {});
});
```

- [ ] **Step C.2: Run it**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/e2e/full-flow.test.ts
```

Expected: 4 todo tests reported, suite passes (Bun reports `todo` as skipped, not failed). This step exists only to prove the path is on the runner's radar.

- [ ] **Step C.3: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/tests/scenarios/paddle/e2e/full-flow.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
test(paddle/e2e): scaffold full-flow integration test

Empty todo placeholders so the scenario directory and test file exist
on disk before the per-scenario assertions land. Later steps replace
each todo with a real test body.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task D: Mock Paddle SDK + first scenario (attach -> checkout URL)

**Files:**
- Modify: `server/tests/scenarios/paddle/e2e/full-flow.test.ts`

- [ ] **Step D.1: Write the failing test for the attach scenario**

Replace the `test.todo("attach returns Paddle checkout URL", ...)` line and the imports with the following body. Keep the other three `test.todo` lines for now — they fail in later steps.

```ts
import { beforeAll, describe, expect, mock, test } from "bun:test";
import {
	type AppEnv,
	type Organization,
	type PaddleProcessorConfig,
	ProcessorType,
} from "@autumn/shared";
import { paddleSign } from "@tests/helpers/paddleSign";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

// Fixed identifiers used by the mocked Paddle SDK + asserted in tests
const FIXED_PADDLE_CUSTOMER_ID = "ctm_01h0000000000000000000000";
const FIXED_PADDLE_TRANSACTION_ID = "txn_01h0000000000000000000000";
const FIXED_PADDLE_SUBSCRIPTION_ID = "sub_01h0000000000000000000000";
const FIXED_PADDLE_PRICE_ID = "pri_01h0000000000000000000001";
const FIXED_CHECKOUT_URL = "https://sandbox-checkout.paddle.com/c/abc123";

// Module-level mock of @paddle/paddle-node-sdk. Bun runs `mock.module` calls
// at import time when placed in a top-level beforeAll OR before any import that
// resolves the module. Here we install it inside the file so all describes
// in this file get the same mock instance.
mock.module("@paddle/paddle-node-sdk", () => {
	const Environment = { sandbox: "sandbox", production: "production" };
	const EventName = {
		SubscriptionCreated: "subscription.created",
		SubscriptionUpdated: "subscription.updated",
		SubscriptionCanceled: "subscription.canceled",
		TransactionCompleted: "transaction.completed",
		TransactionPaid: "transaction.paid",
	};

	class Paddle {
		customers = {
			list: () => ({
				// Paddle's SDK returns an async iterator; expose .next().
				next: async () => ({ done: true, value: undefined }),
				[Symbol.asyncIterator]() {
					return this;
				},
			}),
			create: async ({ email, name }: { email: string; name?: string }) => ({
				id: FIXED_PADDLE_CUSTOMER_ID,
				email,
				name: name ?? null,
			}),
			get: async (id: string) => ({ id, email: "", name: null }),
		};

		transactions = {
			create: async (params: {
				customerId?: string;
				items: Array<{ priceId: string; quantity: number }>;
			}) => ({
				id: FIXED_PADDLE_TRANSACTION_ID,
				status: "draft",
				customerId: params.customerId ?? FIXED_PADDLE_CUSTOMER_ID,
				items: params.items,
				checkout: { url: FIXED_CHECKOUT_URL },
			}),
			get: async (id: string) => ({
				id,
				status: "completed",
				customerId: FIXED_PADDLE_CUSTOMER_ID,
				items: [],
			}),
		};
	}

	// We do NOT mock Webhooks/WebhooksValidator — the e2e test posts real signed
	// bodies and relies on the real validator inside the webhook router.
	const sdk: unknown = require("@paddle/paddle-node-sdk");
	const real = sdk as Record<string, unknown>;

	return {
		...real,
		Paddle,
		Environment,
		EventName,
	};
});

const customerId = "paddle-e2e-flow";

const messagesItem = items.monthlyMessages({ includedUsage: 100 });
const proProductWithPaddlePrice = products.base({
	id: "pro",
	items: [
		{
			...messagesItem,
			// Task 3 added paddle_price_id to price.config — the executor reads this.
			price: {
				...(messagesItem.price ?? {}),
				config: {
					...(messagesItem.price?.config ?? {}),
					paddle_price_id: FIXED_PADDLE_PRICE_ID,
				},
			},
		} as typeof messagesItem,
	],
});

describe("paddle/e2e: full attach -> webhook -> active flow", () => {
	let ctxRef: Awaited<ReturnType<typeof initScenario>>["ctx"];
	let autumnV1Ref: Awaited<ReturnType<typeof initScenario>>["autumnV1"];

	beforeAll(async () => {
		const { ctx, autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProductWithPaddlePrice] }),
				s.customer({}),
				s.deleteCustomer({ customerId }),
			],
			actions: [],
		});
		ctxRef = ctx;
		autumnV1Ref = autumnV1;
	});

	test("attach returns Paddle checkout URL", async () => {
		const result = await autumnV1Ref.billing.attach({
			customer_id: customerId,
			product_id: `pro_${customerId}`,
		});

		expect((result as { payment_url?: string }).payment_url).toBe(
			FIXED_CHECKOUT_URL,
		);
	});

	test.todo("subscription.created activates customer_product");
	test.todo("transaction.completed creates invoice");
	test.todo("re-delivered subscription.created is idempotent");
});
```

- [ ] **Step D.2: Run the test**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun run test:integration tests/scenarios/paddle/e2e/full-flow.test.ts
```

Expected: the first test PASSES; three remain `todo`. If the first FAILS:
- Inspect the failure. Most likely `payment_url` is `null` because the test's org has no Paddle config → confirm that `initScenario` with `s.provider({ type: ProcessorType.Paddle })` populates `paddle_config` on the ctx org. If it doesn't, see "Blocker handling" below.

- [ ] **Step D.3: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/tests/scenarios/paddle/e2e/full-flow.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
test(paddle/e2e): assert attach returns Paddle checkout URL

Mocks @paddle/paddle-node-sdk at the module level so customers.list
returns empty, customers.create + transactions.create return fixed
IDs, and transactions.create surfaces checkout.url. Drives attach
through the public /v1/billing.attach endpoint and asserts payment_url.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

### Blocker handling (if `s.provider({ type: ProcessorType.Paddle })` does not populate `paddle_config`)

Read `server/tests/utils/testInitUtils/initScenario.ts` line ~328 (the `provider` setup function). It only sets `providerType`. The Paddle config (api_key, webhook_secret) on the test org needs to come from somewhere — most likely from the test runner already provisioning a per-group org with `paddle_config` populated, or from an environment variable picked up by the existing `paddle/checkout/paddle-checkout.test.ts` test (which is currently green per Task 4 acceptance).

If the existing checkout test passes but our test fails because of missing config:
1. Read how `paddle/checkout/paddle-checkout.test.ts` resolves config — it relies on the same ctx org. Reuse the same setup.
2. If org config is missing, **add a step inside this file's `beforeAll`** that updates `ctx.org.paddle_config` directly via Drizzle:

```ts
import { OrgService } from "@/internal/orgs/OrgService";

await OrgService.update({
	db: ctxRef.db,
	orgId: ctxRef.org.id,
	updates: {
		billing_provider: ProcessorType.Paddle,
		paddle_connected: true,
		paddle_config: {
			api_key: "pdl_test_dummy_live",
			sandbox_api_key: "pdl_test_dummy_sandbox",
			webhook_secret: "pdl_ntfset_test_dummy",
			sandbox_webhook_secret: "pdl_ntfset_test_dummy",
		} satisfies PaddleProcessorConfig,
	},
});
ctxRef.org = (await OrgService.getById({ db: ctxRef.db, id: ctxRef.org.id }))!;
```

(Confirm the exact `OrgService.update` signature against `server/src/internal/orgs/OrgService.ts` before pasting; if the method takes a different shape, mirror what `paddle-checkout.test.ts` uses.) Use a fresh secret string and remember it: the same string must be passed to `paddleSign` in Task E.

---

## Task E: Webhook helper + subscription.created scenario

**Files:**
- Modify: `server/tests/scenarios/paddle/e2e/full-flow.test.ts`

- [ ] **Step E.1: Add a `postPaddleWebhook` helper inside the test file**

After the `beforeAll`, before the first `test`, add:

```ts
const WEBHOOK_BASE_URL =
	process.env.AUTUMN_TEST_BASE_URL ?? "http://localhost:8080";

const postPaddleWebhook = async ({
	body,
	notificationId,
}: {
	body: Record<string, unknown>;
	notificationId: string;
}): Promise<Response> => {
	const paddleConfig = ctxRef.org.paddle_config as PaddleProcessorConfig;
	const secret =
		(paddleConfig.sandbox_webhook_secret ?? paddleConfig.webhook_secret) || "";
	if (!secret) {
		throw new Error(
			"Paddle webhook secret not set on test org — see Task D blocker handling",
		);
	}

	// Paddle delivers `notification_id` at the top level (not `event_id`); we
	// dedupe on it inside the webhook handlers (Task 5).
	const fullBody = {
		notification_id: notificationId,
		...body,
	};
	const rawBody = JSON.stringify(fullBody);
	const signature = paddleSign({ body: rawBody, secret });

	const env: AppEnv = ctxRef.env;
	return fetch(
		`${WEBHOOK_BASE_URL}/webhooks/paddle/${ctxRef.org.id}/${env}`,
		{
			method: "POST",
			body: rawBody,
			headers: {
				"Content-Type": "application/json",
				"Paddle-Signature": signature,
			},
		},
	);
};
```

- [ ] **Step E.2: Replace the second `test.todo` with a real test**

```ts
test("subscription.created activates customer_product", async () => {
	const nowSec = Math.floor(Date.now() / 1000);
	const periodStart = new Date(nowSec * 1000).toISOString();
	const periodEnd = new Date((nowSec + 30 * 86400) * 1000).toISOString();

	const response = await postPaddleWebhook({
		notificationId: "ntf_01_e2e_sub_created",
		body: {
			event_id: "evt_01_e2e_sub_created",
			event_type: "subscription.created",
			occurred_at: periodStart,
			data: {
				id: FIXED_PADDLE_SUBSCRIPTION_ID,
				status: "active",
				customer_id: FIXED_PADDLE_CUSTOMER_ID,
				transaction_id: FIXED_PADDLE_TRANSACTION_ID,
				started_at: periodStart,
				current_billing_period: { starts_at: periodStart, ends_at: periodEnd },
				items: [
					{ price: { id: FIXED_PADDLE_PRICE_ID }, quantity: 1, status: "active" },
				],
			},
		},
	});

	expect(response.status).toBe(200);

	// Look up the autumn customer + their products.
	const customer = await autumnV1Ref.customers.get(customerId);
	const cusProduct = (customer.products ?? []).find(
		(p) => p.id === `pro_${customerId}`,
	);
	expect(cusProduct).toBeDefined();
	expect(cusProduct?.status).toBe("active");
	// processor.id stores the Paddle subscription id after activation
	expect(
		(cusProduct as unknown as { processor?: { id?: string } }).processor?.id,
	).toBe(FIXED_PADDLE_SUBSCRIPTION_ID);
});
```

- [ ] **Step E.3: Run it**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun run test:integration tests/scenarios/paddle/e2e/full-flow.test.ts
```

Expected: 2 PASS, 2 todo. If the new test FAILS:

- 401/403: signature mismatch — re-read `paddleClient.ts` `getPaddleWebhookSecret` and confirm the test resolves the same secret string for the same env. Print `secret` and the computed `signature` once with `console.log` to diagnose, then remove the log.
- 200 but `cusProduct.status !== "active"`: Task 5's `handlePaddleSubscriptionCreated` is not finding the customer_product by `transaction_id`. Check the lookup key; the parent plan specifies the correlation key is the Paddle transaction id stored in `customer_products.processor.id` after attach. If the implementation persists it elsewhere, this test must adapt to wherever Task 5 actually wrote it.
- 404 on the URL: the dev server isn't running on `localhost:8080`. The user typically has it running per CLAUDE.md ("Never run a 'dev' or 'build' command"); pause and ask them to confirm before continuing.

- [ ] **Step E.4: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/tests/scenarios/paddle/e2e/full-flow.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
test(paddle/e2e): assert subscription.created activates customer_product

Posts a synthesized Paddle subscription.created event signed with the
org's webhook secret to the local webhook endpoint. Asserts the
customer_product status flips to active and the Paddle subscription
id is persisted on processor.id.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task F: transaction.completed scenario

**Files:**
- Modify: `server/tests/scenarios/paddle/e2e/full-flow.test.ts`

- [ ] **Step F.1: Replace the third `test.todo`**

```ts
test("transaction.completed creates invoice", async () => {
	const completedAt = new Date().toISOString();
	const response = await postPaddleWebhook({
		notificationId: "ntf_01_e2e_tx_completed",
		body: {
			event_id: "evt_01_e2e_tx_completed",
			event_type: "transaction.completed",
			occurred_at: completedAt,
			data: {
				id: FIXED_PADDLE_TRANSACTION_ID,
				status: "completed",
				customer_id: FIXED_PADDLE_CUSTOMER_ID,
				subscription_id: FIXED_PADDLE_SUBSCRIPTION_ID,
				billed_at: completedAt,
				currency_code: "USD",
				details: {
					totals: {
						total: "1000",
						grand_total: "1000",
						currency_code: "USD",
					},
				},
				items: [
					{ price: { id: FIXED_PADDLE_PRICE_ID }, quantity: 1 },
				],
			},
		},
	});

	expect(response.status).toBe(200);

	// Read invoice straight from DB — autumn /v1 customer view exposes invoices
	// but the snake_case shape there is not paddle-specific yet.
	const { invoices } = await import("@autumn/shared");
	const { eq } = await import("drizzle-orm");
	const rows = await ctxRef.db
		.select()
		.from(invoices)
		.where(eq(invoices.provider_id, FIXED_PADDLE_TRANSACTION_ID));

	expect(rows.length).toBe(1);
	expect(rows[0].processor_type).toBe("paddle");
});
```

- [ ] **Step F.2: Run it**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun run test:integration tests/scenarios/paddle/e2e/full-flow.test.ts
```

Expected: 3 PASS, 1 todo.

- [ ] **Step F.3: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/tests/scenarios/paddle/e2e/full-flow.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
test(paddle/e2e): assert transaction.completed writes invoice row

Synthesizes a Paddle transaction.completed event for the same
transaction id used at attach. Verifies an invoices row exists with
processor_type='paddle' and provider_id set to the Paddle txn id.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task G: Idempotency scenario

**Files:**
- Modify: `server/tests/scenarios/paddle/e2e/full-flow.test.ts`

- [ ] **Step G.1: Replace the fourth `test.todo`**

```ts
test("re-delivered subscription.created is idempotent", async () => {
	const { invoices, subscriptions: subscriptionsTable } = await import(
		"@autumn/shared"
	);
	const { eq } = await import("drizzle-orm");

	// Snapshot DB state.
	const invoicesBefore = await ctxRef.db
		.select()
		.from(invoices)
		.where(eq(invoices.provider_id, FIXED_PADDLE_TRANSACTION_ID));
	const subsBefore = await ctxRef.db
		.select()
		.from(subscriptionsTable)
		.where(eq(subscriptionsTable.provider_id, FIXED_PADDLE_SUBSCRIPTION_ID));

	const periodStart = new Date().toISOString();
	const periodEnd = new Date(Date.now() + 30 * 86400 * 1000).toISOString();

	// Re-deliver the same notification_id used in Task E.
	const response = await postPaddleWebhook({
		notificationId: "ntf_01_e2e_sub_created",
		body: {
			event_id: "evt_01_e2e_sub_created",
			event_type: "subscription.created",
			occurred_at: periodStart,
			data: {
				id: FIXED_PADDLE_SUBSCRIPTION_ID,
				status: "active",
				customer_id: FIXED_PADDLE_CUSTOMER_ID,
				transaction_id: FIXED_PADDLE_TRANSACTION_ID,
				started_at: periodStart,
				current_billing_period: { starts_at: periodStart, ends_at: periodEnd },
				items: [
					{ price: { id: FIXED_PADDLE_PRICE_ID }, quantity: 1, status: "active" },
				],
			},
		},
	});

	expect(response.status).toBe(200);

	const invoicesAfter = await ctxRef.db
		.select()
		.from(invoices)
		.where(eq(invoices.provider_id, FIXED_PADDLE_TRANSACTION_ID));
	const subsAfter = await ctxRef.db
		.select()
		.from(subscriptionsTable)
		.where(eq(subscriptionsTable.provider_id, FIXED_PADDLE_SUBSCRIPTION_ID));

	// No new rows; existing rows untouched in count.
	expect(invoicesAfter.length).toBe(invoicesBefore.length);
	expect(subsAfter.length).toBe(subsBefore.length);
});
```

> **Note:** if `subscriptionsTable.provider_id` is named differently (e.g. `processor_id`, `paddle_subscription_id`), correct the column reference. Verify against `shared/models/subModels/subTable.ts` before running.

- [ ] **Step G.2: Run the full file**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun run test:integration tests/scenarios/paddle/e2e/full-flow.test.ts
```

Expected: 4 PASS.

- [ ] **Step G.3: Run the broader paddle suite to confirm no regressions**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun run test:integration tests/scenarios/paddle
```

Expected: all paddle scenarios green.

- [ ] **Step G.4: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "tests/scenarios/paddle/e2e/full-flow|tests/helpers/paddleSign" || echo "clean"
```

Expected: `clean`.

- [ ] **Step G.5: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/tests/scenarios/paddle/e2e/full-flow.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
test(paddle/e2e): assert webhook re-delivery is idempotent

Replays the same subscription.created notification_id and asserts no
new invoices or subscriptions rows are written. Backstops Task 5's
dedup contract end-to-end.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task H: Manual runbook

**Files:**
- Create: `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md`

- [ ] **Step H.1: Write the runbook file**

Create `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md` with **exactly** the following content:

````markdown
# Paddle Sandbox End-to-End Runbook

**Audience:** A human operator validating that the Paddle integration works against the real Paddle sandbox. Run this once after Tasks 1–6 land and any time you suspect drift in the live integration.

**Estimated time:** 25 minutes for first run; 10 minutes once your sandbox account is provisioned.

**Prerequisites**

- A Paddle sandbox account ([sandbox-vendors.paddle.com](https://sandbox-vendors.paddle.com)).
- The autumn dev stack running locally:
  ```bash
  docker compose -f docker-compose.unix.yml up -d
  cd server && bun d   # in another terminal; user-managed per CLAUDE.md
  cd vite && bun dev   # autumn dashboard
  cd ~/autumn-demo/frontend && bun dev   # the demo app, Task 6
  ```
- `~/autumn-demo` cloned and dependencies installed (Task 6).
- A localtunnel domain for the local server. The compose stack already starts a localtunnel container; grab the URL from `docker compose logs localtunnel` — it looks like `https://autumn-dev-<slug>.loca.lt`.

---

## Step 1 — Configure Paddle sandbox keys in autumn

1. Sign in to [sandbox-vendors.paddle.com](https://sandbox-vendors.paddle.com).
2. **Developer tools → Authentication → API keys** → "New API key" → **Create**. Copy the key (starts with `pdl_sdbx_`).
3. **Developer tools → Notifications → New destination**:
   - **Type:** Webhook.
   - **URL:** `https://<your-localtunnel-domain>/webhooks/paddle/<your-org-id>/sandbox`
     - Find `<your-org-id>` in the autumn dashboard → **Developer → Settings**.
   - **Events:** at minimum check `subscription.created`, `subscription.updated`, `subscription.canceled`, `transaction.completed`, `transaction.paid`.
   - **Save** → copy the **Endpoint secret key** (starts with `pdl_ntfset_`).
4. In the autumn dashboard, go to **Developer → Configure Paddle** and paste:
   - `sandbox_api_key`: the key from step 2
   - `sandbox_webhook_secret`: the secret from step 3
   - **Save**.
5. **Developer → Billing provider** → switch the active provider to **Paddle** if not already.

---

## Step 2 — Create a Paddle product + price in the sandbox

1. **Catalog → Products → New product**.
2. Name it `Autumn E2E Pro`. Save. Copy the product ID (`pro_…`).
3. On the product page → **New price** → **Recurring**, $10 USD, monthly. Save. Copy the **price ID** (starts with `pri_…`).

---

## Step 3 — Create the matching plan in autumn

1. In the autumn dashboard → **Products** → **New product** → ID `pro-e2e`.
2. Add a paid item — e.g. messages with $10/month. In the price config, paste the Paddle price ID into the new **Paddle Price ID** field (added in Task 3).
3. **Save**. The save call validates the Paddle price ID against the sandbox; if Paddle returns 404, re-check the ID.

---

## Step 4 — Drive a checkout from the demo

1. Open the demo: `http://localhost:5173` (or whatever port `~/autumn-demo/frontend` runs on).
2. Sign in with a fresh email (e.g. `paddle-e2e-+<timestamp>@yourdomain.test`).
3. Click **Subscribe to Pro**.
4. The Paddle.js overlay should open with the price you set in step 2.
5. Use a Paddle sandbox test card: `4242 4242 4242 4242`, any future expiry, any CVC, any postal. **Subscribe**.
6. Wait for the overlay to close ("Thank you").

---

## Step 5 — Verify webhook delivery

1. In a third terminal, follow the server logs:
   ```bash
   docker compose -f docker-compose.unix.yml logs -f server | grep -i paddle
   ```
2. You should see, in order:
   - `Paddle webhook received: transaction.created`
   - `Paddle webhook received: transaction.completed` (or `.paid`)
   - `Paddle webhook received: subscription.created`
3. If nothing arrives within 30 seconds, check:
   - localtunnel still up? (`docker compose ps localtunnel`)
   - Paddle dashboard → **Notifications → Logs** for the destination — does it show 200s? If 4xx/5xx, click into the failed delivery for the response body.
   - The autumn server's logs for "Webhook signature verification failed" (Task 1).

---

## Step 6 — Verify autumn DB state

In a Postgres client (or `bun run server/check.ts` if it surfaces these):

```sql
-- Replace 'paddle-e2e-...' with the customer email/id you used.

select cp.id, cp.status, cp.processor
from customer_products cp
join customers c on c.internal_id = cp.internal_customer_id
where c.email like 'paddle-e2e%'
order by cp.created_at desc
limit 5;
```

**Expected:** one row with `status = 'active'` and `processor->>'id'` matching the Paddle subscription ID from Paddle's dashboard.

```sql
select id, status, processor_type, provider_id, total, currency, hosted_invoice_url
from invoices
where processor_type = 'paddle'
order by created_at desc
limit 5;
```

**Expected:** at least one row with `processor_type = 'paddle'`, `provider_id = 'txn_...'` (Paddle transaction id), `total` matching the price you set, and `hosted_invoice_url` populated.

```sql
select id, provider_id, current_period_start, current_period_end
from subscriptions
where provider_id like 'sub_%'
order by created_at desc
limit 5;
```

**Expected:** one row with the Paddle subscription id and a 1-month period.

---

## Step 7 — Cleanup

- Cancel the test subscription from the Paddle sandbox dashboard (**Customers → \<the test customer\> → Subscriptions → Cancel**) so future runs don't accumulate active subs.
- Optionally delete the autumn customer:
  ```bash
  bun run server/scripts/clearMaster.ts   # or via the autumn dashboard
  ```

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Demo overlay never opens | Confirm `client_token` is set on the org (Task 6) and `paddle.js` initialized — check browser console. |
| Overlay opens but `Subscribe` button does nothing | Demo isn't sending the items array correctly — check the network tab for `/v1/billing.attach` response and `Paddle.Checkout.open(...)` payload. |
| Webhook delivery returns 401 | Webhook secret mismatch. Re-paste the secret from Paddle into autumn → **Configure Paddle**. |
| Webhook delivery returns 400 "Invalid webhook signature" | Body parser is mutating the payload. The router must use `c.req.text()` (raw) before validation — confirm Task 1 didn't regress to `c.req.json()`. |
| `customer_products` stays in `scheduled` | `subscription.created` either didn't arrive or the handler couldn't correlate. Check server logs for the Paddle transaction id used at attach vs the one in the webhook event. |
| Same row written twice in `invoices` | Idempotency regression in Task 5. Re-deliver the same `notification_id` from the Paddle dashboard "Logs → Resend" — should be a no-op. |

````

- [ ] **Step H.2: Lint/format the runbook**

(Markdown only — no code changes.) Confirm the file renders by opening it in your editor.

- [ ] **Step H.3: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
docs(paddle): add e2e sandbox runbook for Task 7

Covers: configuring Paddle sandbox keys + webhook destination,
creating a sandbox product/price, mapping it onto an autumn plan,
driving the demo checkout with a sandbox test card, verifying
webhook arrival, and verifying autumn customer_products / invoices
/ subscriptions DB state.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

## Task I: Final acceptance

- [ ] **Step I.1: Run the full paddle scenario suite once more**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun run test:integration tests/scenarios/paddle
```

Expected: all green.

- [ ] **Step I.2: Run the full paddle unit test suite**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/unit/paddle
```

Expected: all green.

- [ ] **Step I.3: Typecheck the touched files**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "tests/(helpers/paddleSign|scenarios/paddle/e2e/full-flow|unit/paddle/paddleSign)" || echo "clean"
```

Expected: `clean`.

- [ ] **Step I.4: Update the parent plan checkbox**

In `docs/superpowers/plans/2026-05-10-paddle-purchase-flow.md`, line ~282, change `- [ ] Task 7 complete` to `- [x] Task 7 complete`.

```bash
git -C /Users/nikrabaev/Work/personal/autumn add docs/superpowers/plans/2026-05-10-paddle-purchase-flow.md
git -C /Users/nikrabaev/Work/personal/autumn commit -m "$(cat <<'EOF'
docs(paddle): mark Task 7 (e2e smoke) complete

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step I.5: Hand off to code-reviewer**

Invoke the code-review skill:

```text
Review the commits added in Task 7 (paddle e2e smoke). Focus on:
- paddleSign helper correctness vs the SDK validator
- e2e test isolation (fixed IDs, idempotent setup, cleanup)
- runbook accuracy (URLs, env switching, expected DB state)
```

Address any reviewer findings before declaring the task complete.

---

## Self-review

**Spec coverage:**

- Manual runbook with config → plan → demo → verify steps. ✓ (Task H)
- Automated integration test that drives attach via the public API. ✓ (Task D)
- Test posts fixture webhook bodies signed with the local secret. ✓ (Task E, F, G — `paddleSign` + `postPaddleWebhook`)
- Test asserts DB state. ✓ (Task E asserts customer_product, F asserts invoices, G asserts no duplicate rows)
- Idempotent (safe to run repeatedly). ✓ (`s.deleteCustomer` in `beforeAll`; fixed Paddle IDs let re-runs converge instead of accumulating rows; webhook handlers themselves dedupe via Task 5)
- HMAC signing helper at `server/tests/helpers/paddleSign.ts`. ✓ (created in Task 1; Task A round-trips it against the real SDK)
- Test location `server/tests/scenarios/paddle/e2e/full-flow.test.ts`. ✓
- Runbook at `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md` with embedded content. ✓ (Task H)

**Placeholder scan:** No "TBD" / "fill in" / "implement later" prose. Every step that touches code includes the actual code. Two conditional branches (Task D blocker + Task G column-name verification) explicitly point at the file to read for the right value rather than handwaving.

**Type/name consistency:**

- `payment_url` (snake_case) used consistently in test assertions, matching `billingResultToResponse.ts`.
- `processor.id` used consistently for both Stripe and Paddle subscription persistence per the parent plan.
- `provider_id` + `processor_type` field names match `shared/models/cusModels/invoiceModels/invoiceTable.ts` (verified directly).
- `paddle_price_id` field on `price.config` matches Task 3's chosen Option A.
- Fixed Paddle ID constants (`FIXED_PADDLE_*`) are defined once at file top and referenced symbolically in every test — no string duplication.
- `notification_id` (not `event_id`) is the dedup key per parent plan Task 5; the test's idempotency case re-uses the same `notification_id` deliberately.

**Risks acknowledged:**

- The plan depends on Tasks 1–6 having landed correctly. Step 0.1 catches that.
- The plan depends on `initScenario` provisioning a Paddle org with `paddle_config` populated. Task D's blocker section names the exact remediation if it doesn't.
- The dev server must be running on `localhost:8080` (per CLAUDE.md). Task E.3 explicitly tells the executor to ask the user to confirm rather than try to start it.

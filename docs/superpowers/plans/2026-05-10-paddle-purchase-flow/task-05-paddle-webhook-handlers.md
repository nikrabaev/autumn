# Paddle Webhook Handlers Implementation Plan (Task 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the five empty stub Paddle webhook handlers (`subscription.created`, `subscription.updated`, `subscription.canceled`, `transaction.completed`, `transaction.paid`) with idempotent, fixture-driven implementations that close the loop between a Paddle sandbox checkout and autumn's `customer_products` / `subscriptions` / `invoices` tables.

**Architecture:**
- Six commits, six sub-tasks. 5a lands the dedup table + router gating; 5b–5f land one handler each.
- Correlation strategy: the attach flow (Task 4) stored the Paddle transaction ID at `customerProducts.processor` (jsonb, shape `{ type: 'paddle', id: <paddle-txn-id> }`). `subscription.created` arrives with `event.data.transactionId` — that's the join key. Once that handler runs, the row's `processor.id` is replaced with the Paddle subscription ID, and autumn's `subscription_ids` array carries the same value.
- All handlers use `paddle.webhooks.unmarshal` output (`EventNotification` already typed at the router; `event.data` is the SDK class, not raw JSON).
- Idempotency: `paddle_webhook_events.notification_id` is the dedup key. Falls back to `eventId` when Paddle delivers a real-time event without a `notificationId` (sandbox simulator, Webhook test panel — `notificationId` is `string | null` per `node_modules/.bun/@paddle+paddle-node-sdk@3.6.1/.../entities/events/event.d.ts`).

**Tech Stack:**
- Bun + Hono + Drizzle (`@autumn/shared` exports)
- `@paddle/paddle-node-sdk@^3.6.1`
- Zod v4 (`import { z } from "zod/v4";`)
- Postgres / drizzle-kit (`shared/drizzle/`)
- Test runner: `bun test --timeout 0 --preload ./tests/setup-integration-tests.ts`

**Pre-task assumptions (Tasks 1–4 landed):**
- Webhook signature verification is real (Task 1). The router has `event` typed as the parsed SDK `EventNotification`.
- `customers.processor` jsonb carries the Paddle customer ID for Paddle-backed autumn customers (Task 2). The exact shape was decided in Task 2's per-task plan — assume `{ type: 'paddle', id: '<paddle-customer-id>' }` and read it via `customer.processor?.id`.
- Each `Price` carries `paddle_price_id` (Task 3).
- Task 4 introduced the value `'paddle'` to `CustomerProductProcessor['type']` in `shared/models/cusProductModels/cusProductTable.ts`. **If this widening was not done in Task 4, sub-task 5b's first commit must do it** — see the bottom of 5b for the fallback edit.

**Branch:** `nikrabaev/paddle-support-rebased`. One commit per sub-task minimum.

---

## Files involved (whole-task overview)

**Created:**
- `shared/models/paddleModels/paddleWebhookEventTable.ts`
- `shared/drizzle/0011_paddle_webhook_events.sql`
- `server/src/external/paddle/webhookEvents/markPaddleEventProcessed.ts`
- `server/src/external/paddle/webhookHandlers/_helpers/parseSubscriptionPeriod.ts`
- `server/src/external/paddle/webhookHandlers/_helpers/upsertPaddleInvoice.ts`
- `server/tests/fixtures/paddle/subscription.created.json`
- `server/tests/fixtures/paddle/subscription.updated.price-change.json`
- `server/tests/fixtures/paddle/subscription.updated.cycle-change.json`
- `server/tests/fixtures/paddle/subscription.canceled.json`
- `server/tests/fixtures/paddle/transaction.completed.json`
- `server/tests/fixtures/paddle/transaction.paid.json`
- `server/tests/fixtures/paddle/_recorded/full-flow.json`  (one recorded fixture only)
- `server/tests/utils/paddleWebhookFixtures.ts`
- `server/tests/scenarios/paddle/webhooks/dedup-store.test.ts`
- `server/tests/scenarios/paddle/webhooks/subscription-created.test.ts`
- `server/tests/scenarios/paddle/webhooks/subscription-updated.test.ts`
- `server/tests/scenarios/paddle/webhooks/subscription-canceled.test.ts`
- `server/tests/scenarios/paddle/webhooks/transaction-completed.test.ts`
- `server/tests/scenarios/paddle/webhooks/transaction-paid.test.ts`

**Modified:**
- `shared/db/schema.ts` (export `paddleWebhookEvents`)
- `shared/models/cusProductModels/cusProductTable.ts` (widen `CustomerProductProcessor.type` if Task 4 didn't)
- `server/src/external/paddle/paddleWebhookRouter.ts` (gate on dedup helper)
- `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated.ts`
- `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionUpdated.ts`
- `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCanceled.ts`
- `server/src/external/paddle/webhookHandlers/handlePaddleTransactionCompleted.ts`
- `server/src/external/paddle/webhookHandlers/handlePaddleTransactionPaid.ts`

---

## Stripe parallels — reference table

| Paddle handler | Stripe parallel (read first) |
| --- | --- |
| `handlePaddleSubscriptionCreated` | `server/src/external/stripe/webhookHandlers/handleStripeSubscriptionCreated/handleStripeSubscriptionCreated.ts` (+ `setupStripeSubscriptionCreatedContext.ts`) |
| `handlePaddleSubscriptionUpdated` | `server/src/external/stripe/webhookHandlers/handleStripeSubscriptionUpdated/handleStripeSubscriptionUpdated.ts` |
| `handlePaddleSubscriptionCanceled` | `server/src/external/stripe/webhookHandlers/handleStripeSubscriptionDeleted/handleStripeSubscriptionDeleted.ts` |
| `handlePaddleTransactionCompleted` | `server/src/external/stripe/webhookHandlers/handleStripeInvoiceFinalized/handleStripeInvoiceFinalized.ts` (+ `common/upsertAutumnInvoice.ts`) |
| `handlePaddleTransactionPaid` | `server/src/external/stripe/webhookHandlers/handleStripeInvoicePaid/handleStripeInvoicePaid.ts` (+ `common/upsertAutumnInvoice.ts`) |

These are reference reads only — do not import from them. Paddle handlers must not depend on Stripe context types.

---

## Fixture-capture conventions

**Default = synthesized.** A `synthesized` fixture is a JSON object that satisfies `EventNotification`'s response shape (snake_case body — what Paddle posts on the wire). It is fed into the SDK's `unmarshal` from a test helper to get a parsed `EventNotification`, so test code asserts against the same class instances production code sees.

**Recorded fixtures** are reserved for the e2e test (sub-task 5f's bonus end-to-end test). Capture flow:
1. Run server + localtunnel container per `docker-compose.unix.yml`.
2. Trigger a real sandbox checkout (manual).
3. Tail server logs; copy the raw JSON body Paddle delivered.
4. Redact: replace any `*@*` email with `redacted@autumn.test`, any IP, and any name. Leave IDs (`txn_…`, `sub_…`, `ctm_…`) intact — they're sandbox-only.
5. Save to `server/tests/fixtures/paddle/_recorded/<event>.json` and commit.

`server/tests/utils/paddleWebhookFixtures.ts` exposes:
```ts
import { Paddle } from "@paddle/paddle-node-sdk";

const paddle = new Paddle("apikey-not-used-for-unmarshal", { environment: "sandbox" });

export const loadPaddleEvent = async ({ name }: { name: string }): Promise<EventNotification> => {
	const raw = await Bun.file(
		`${import.meta.dir}/../fixtures/paddle/${name}.json`,
	).text();
	// unmarshal also verifies a signature — for tests we sign with a fixed secret.
	const sig = signFixture({ rawBody: raw, secret: TEST_PADDLE_WEBHOOK_SECRET });
	return paddle.webhooks.unmarshal(raw, TEST_PADDLE_WEBHOOK_SECRET, sig);
};
```
The `signFixture` helper is the same one Task 1 wrote for its tests — reuse it. Each fixture file's top-level structure is `{ event_id, notification_id, event_type, occurred_at, data: { ... } }` to match what Paddle's webhook server sends.

---

## Sub-task 5a: Idempotency / event-dedup store

**Why first:** Without this, every other handler test must implement its own dedup, and the router needs to know about the table to gate dispatch.

**Files:**
- Create: `shared/models/paddleModels/paddleWebhookEventTable.ts`
- Create: `shared/drizzle/0011_paddle_webhook_events.sql`
- Modify: `shared/db/schema.ts`
- Create: `server/src/external/paddle/webhookEvents/markPaddleEventProcessed.ts`
- Modify: `server/src/external/paddle/paddleWebhookRouter.ts`
- Test: `server/tests/scenarios/paddle/webhooks/dedup-store.test.ts`

---

- [ ] **Step 1: Write the failing dedup-store test**

Create `server/tests/scenarios/paddle/webhooks/dedup-store.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { markPaddleEventProcessed } from "@/external/paddle/webhookEvents/markPaddleEventProcessed";

describe("paddle/webhooks: dedup store", () => {
	const customerId = "paddle-dedup";
	const proProduct = products.base({
		id: "pro",
		items: [items.monthlyMessages({ includedUsage: 100 })],
	});

	test("first call returns true; second call returns false (no duplicate row)", async () => {
		const { ctx } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const first = await markPaddleEventProcessed({
			db: ctx.db,
			notificationId: "ntf_dedup_test_1",
			eventType: "subscription.created",
			orgId: ctx.org.id,
		});
		const second = await markPaddleEventProcessed({
			db: ctx.db,
			notificationId: "ntf_dedup_test_1",
			eventType: "subscription.created",
			orgId: ctx.org.id,
		});

		expect(first).toBe(true);
		expect(second).toBe(false);
	});
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/dedup-store.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: import error — `markPaddleEventProcessed` does not exist.

- [ ] **Step 3: Create the drizzle table model**

Write `shared/models/paddleModels/paddleWebhookEventTable.ts`:

```ts
import type { InferInsertModel, InferSelectModel } from "drizzle-orm";
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const paddleWebhookEvents = pgTable(
	"paddle_webhook_events",
	{
		notification_id: text("notification_id").primaryKey().notNull(),
		event_type: text("event_type").notNull(),
		org_id: text("org_id").notNull(),
		received_at: timestamp("received_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(table) => [
		index("idx_paddle_webhook_events_org_received_at").on(
			table.org_id,
			table.received_at,
		),
	],
);

export type PaddleWebhookEvent = InferSelectModel<typeof paddleWebhookEvents>;
export type InsertPaddleWebhookEvent = InferInsertModel<typeof paddleWebhookEvents>;
```

- [ ] **Step 4: Wire the table into shared/db/schema.ts**

Edit `shared/db/schema.ts`:
- Add (alphabetised near other imports): `import { paddleWebhookEvents } from "../models/paddleModels/paddleWebhookEventTable.js";`
- Add `paddleWebhookEvents,` to the export block where other tables are exported (between `subscriptions` and `rewards` is fine).

- [ ] **Step 5: Write the migration SQL**

Create `shared/drizzle/0011_paddle_webhook_events.sql`:

```sql
CREATE TABLE IF NOT EXISTS "paddle_webhook_events" (
	"notification_id" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"org_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_paddle_webhook_events_org_received_at"
	ON "paddle_webhook_events" USING btree ("org_id", "received_at");
```

`IF NOT EXISTS` keeps re-runs safe (matches the cross-task standard for swallowing `42P07` / `42701`).

- [ ] **Step 6: Update drizzle metadata for the new migration**

Run: `cd /Users/nikrabaev/Work/personal/autumn/shared && bunx drizzle-kit generate`
Expected: drizzle confirms `0011_paddle_webhook_events` is registered (or no-ops if the SQL is already named correctly). Inspect `shared/drizzle/meta/_journal.json` and add the `0011` entry by hand if generate did not pick up the manual SQL.

If the generator wants to rewrite the SQL we authored, discard its rewrite and keep ours — drizzle-kit's auto-generation will not produce the `IF NOT EXISTS` form we need for re-runs.

- [ ] **Step 7: Apply the migration locally**

Run: `cd /Users/nikrabaev/Work/personal/autumn/shared && bunx drizzle-kit migrate` (or whatever the project uses to apply the SQL — check `shared/package.json` "migrate" / "push" scripts).
Expected: table `paddle_webhook_events` exists.

- [ ] **Step 8: Implement markPaddleEventProcessed**

Write `server/src/external/paddle/webhookEvents/markPaddleEventProcessed.ts`:

```ts
import { paddleWebhookEvents } from "@autumn/shared";
import type { DrizzleCli } from "@/db/initDrizzle.js";

/**
 * Inserts a notification row; returns true if newly inserted, false if it
 * already existed (i.e. this is a redelivery).
 */
export const markPaddleEventProcessed = async ({
	db,
	notificationId,
	eventType,
	orgId,
}: {
	db: DrizzleCli;
	notificationId: string;
	eventType: string;
	orgId: string;
}): Promise<boolean> => {
	const inserted = await db
		.insert(paddleWebhookEvents)
		.values({
			notification_id: notificationId,
			event_type: eventType,
			org_id: orgId,
		})
		.onConflictDoNothing({ target: paddleWebhookEvents.notification_id })
		.returning({ notification_id: paddleWebhookEvents.notification_id });

	return inserted.length === 1;
};
```

- [ ] **Step 9: Run the dedup test and confirm it passes**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/dedup-store.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: PASS.

- [ ] **Step 10: Add a router-level redelivery test**

Append to the same test file:

```ts
test("router skips handler dispatch on redelivery", async () => {
	// This test asserts the gate via direct router invocation.
	// We use the same fixture loader the per-handler tests use; the assertion
	// is "the second POST does NOT mutate any cusProduct".
	const { ctx, autumnV1 } = await initScenario({
		customerId: `${customerId}-redeliver`,
		setup: [
			s.provider({ type: ProcessorType.Paddle }),
			s.products({ list: [proProduct] }),
			s.customer({}),
		],
		actions: [s.attach({ productId: "pro" })],
	});

	// Manually pre-mark the notification so the handler is gated out.
	await markPaddleEventProcessed({
		db: ctx.db,
		notificationId: "ntf_router_skip_test",
		eventType: "subscription.created",
		orgId: ctx.org.id,
	});

	// POST a fixture with the same notification_id; the handler must not run.
	// (We assert by checking that customer_products.status is still whatever
	// the attach left it — i.e. the subscription.created handler was NOT invoked.)
	const customerBefore = await autumnV1.customers.get(`${customerId}-redeliver`);
	const statusBefore = customerBefore.products?.[0]?.status;

	await postPaddleWebhook({
		ctx,
		fixture: "subscription.created",
		overrides: { notification_id: "ntf_router_skip_test" },
	});

	const customerAfter = await autumnV1.customers.get(`${customerId}-redeliver`);
	expect(customerAfter.products?.[0]?.status).toBe(statusBefore);
});
```

This depends on `postPaddleWebhook` from `server/tests/utils/paddleWebhookFixtures.ts` (created next step) and the `subscription.created` fixture (created in 5b). Mark this test `.skip` for now and remove the skip in 5b's last step.

Use `test.skip(...)` (Bun's skip syntax). The router-level skip test will be unskipped at the end of 5b once the fixture and helper exist.

- [ ] **Step 11: Wire markPaddleEventProcessed into the router**

Edit `server/src/external/paddle/paddleWebhookRouter.ts`. After Task 1's signature verification step, before the `switch (event.eventType)` block, add:

```ts
const dedupKey = event.notificationId ?? event.eventId;
if (!dedupKey) {
	ctx.logger.warn("Paddle webhook missing notificationId and eventId; skipping");
	return c.json({ received: true });
}
const isNew = await markPaddleEventProcessed({
	db: ctx.db,
	notificationId: dedupKey,
	eventType: event.eventType,
	orgId: ctx.org.id,
});
if (!isNew) {
	ctx.logger.info(
		`Paddle webhook ${event.eventType} ${dedupKey} already processed; skipping`,
	);
	return c.json({ received: true });
}
```

Note `ctx.org` and `ctx.db` are populated by Task 1's webhook router (which calls `c.set("ctx", { ...ctx, org: organization })` immediately after `OrgService.getWithFeatures` resolves the org from `:orgId`). Read `ctx` via `c.get("ctx")` in this edit so the dedup gate sees the org-augmented ctx.

- [ ] **Step 12: Run the dedup-store test file (full)**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/dedup-store.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: the first test passes; the second test still skipped.

- [ ] **Step 13: Type-check the touched files**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E 'paddle|webhookEvents|paddleWebhookRouter'`
Expected: zero errors mentioning the files we touched.

Also: `cd /Users/nikrabaev/Work/personal/autumn/shared && bun ts 2>&1 | grep -E 'paddleModels|paddleWebhookEvent'`
Expected: zero errors.

- [ ] **Step 14: Commit**

```bash
git add shared/models/paddleModels/paddleWebhookEventTable.ts \
	shared/drizzle/0011_paddle_webhook_events.sql \
	shared/drizzle/meta/_journal.json \
	shared/db/schema.ts \
	server/src/external/paddle/webhookEvents/markPaddleEventProcessed.ts \
	server/src/external/paddle/paddleWebhookRouter.ts \
	server/tests/scenarios/paddle/webhooks/dedup-store.test.ts
git commit -m "feat(paddle): add webhook event dedup store and router gate"
```

---

## Sub-task 5b: `subscription.created` handler

**Why second:** This is the canonical "checkout completed" signal. Until this handler works the customer stays on the empty cusProduct that attach inserted.

**Files:**
- Create: `server/src/external/paddle/webhookHandlers/_helpers/parseSubscriptionPeriod.ts`
- Modify: `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated.ts`
- Create: `server/tests/utils/paddleWebhookFixtures.ts`
- Create: `server/tests/fixtures/paddle/subscription.created.json`
- Test: `server/tests/scenarios/paddle/webhooks/subscription-created.test.ts`

---

- [ ] **Step 1: Build the synthesized subscription.created fixture**

Create `server/tests/fixtures/paddle/subscription.created.json`. The shape matches `IEventsResponse<ISubscriptionCreatedNotificationResponse>` — i.e. snake_case keys.

```json
{
	"event_id": "evt_test_sub_created_001",
	"notification_id": "ntf_test_sub_created_001",
	"event_type": "subscription.created",
	"occurred_at": "2026-05-10T12:00:00.000Z",
	"data": {
		"id": "sub_paddle_test_001",
		"status": "active",
		"transaction_id": "txn_paddle_test_001",
		"customer_id": "ctm_paddle_test_001",
		"address_id": "add_paddle_test_001",
		"business_id": null,
		"currency_code": "USD",
		"created_at": "2026-05-10T12:00:00.000Z",
		"updated_at": "2026-05-10T12:00:00.000Z",
		"started_at": "2026-05-10T12:00:00.000Z",
		"first_billed_at": "2026-05-10T12:00:00.000Z",
		"next_billed_at": "2026-06-10T12:00:00.000Z",
		"paused_at": null,
		"canceled_at": null,
		"discount": null,
		"collection_mode": "automatic",
		"billing_details": null,
		"current_billing_period": {
			"starts_at": "2026-05-10T12:00:00.000Z",
			"ends_at": "2026-06-10T12:00:00.000Z"
		},
		"billing_cycle": { "interval": "month", "frequency": 1 },
		"scheduled_change": null,
		"items": [
			{
				"status": "active",
				"quantity": 1,
				"recurring": true,
				"created_at": "2026-05-10T12:00:00.000Z",
				"updated_at": "2026-05-10T12:00:00.000Z",
				"previously_billed_at": null,
				"next_billed_at": "2026-06-10T12:00:00.000Z",
				"trial_dates": null,
				"price": {
					"id": "pri_paddle_test_001",
					"product_id": "pro_paddle_test_001",
					"description": "Pro monthly",
					"name": "Pro",
					"type": "standard",
					"billing_cycle": { "interval": "month", "frequency": 1 },
					"trial_period": null,
					"tax_mode": "account_setting",
					"unit_price": { "amount": "1000", "currency_code": "USD" },
					"unit_price_overrides": [],
					"quantity": { "minimum": 1, "maximum": 100 },
					"status": "active",
					"custom_data": null,
					"import_meta": null
				},
				"product": null
			}
		],
		"custom_data": null,
		"import_meta": null
	}
}
```

The `transaction_id` and `customer_id` here MUST match what the test scenario inserts via `s.attach({...})` — see step 4 for how the test sets that up.

- [ ] **Step 2: Build the fixtures helper**

Create `server/tests/utils/paddleWebhookFixtures.ts`:

```ts
import type { EventNotification } from "@paddle/paddle-node-sdk";
import { Paddle } from "@paddle/paddle-node-sdk";
import { paddleSign } from "@tests/helpers/paddleSign";
import type { TestContext } from "./testInitUtils/createTestContext.js";

export const TEST_PADDLE_WEBHOOK_SECRET = "pdl_ntfset_test_secret";

const sandboxPaddle = new Paddle("apikey-not-used", { environment: "sandbox" });

const loadRaw = async ({
	name,
	overrides,
}: {
	name: string;
	overrides?: Record<string, unknown>;
}): Promise<string> => {
	const path = `${import.meta.dir}/../fixtures/paddle/${name}.json`;
	const raw = await Bun.file(path).text();
	if (!overrides) return raw;
	const parsed = JSON.parse(raw);
	for (const [k, v] of Object.entries(overrides)) parsed[k] = v;
	return JSON.stringify(parsed);
};

export const loadPaddleEvent = async ({
	name,
	overrides,
}: {
	name: string;
	overrides?: Record<string, unknown>;
}): Promise<EventNotification> => {
	const rawBody = await loadRaw({ name, overrides });
	const sig = paddleSign({ body: rawBody, secret: TEST_PADDLE_WEBHOOK_SECRET });
	return sandboxPaddle.webhooks.unmarshal(
		rawBody,
		TEST_PADDLE_WEBHOOK_SECRET,
		sig,
	) as EventNotification;
};

/**
 * Posts a fixture against the locally-running router. Use this in tests that
 * exercise the router's dedup gate; for unit-style handler tests use
 * `loadPaddleEvent` and call the handler function directly.
 */
export const postPaddleWebhook = async ({
	ctx,
	fixture,
	overrides,
}: {
	ctx: TestContext;
	fixture: string;
	overrides?: Record<string, unknown>;
}): Promise<Response> => {
	const rawBody = await loadRaw({ name: fixture, overrides });
	const sig = paddleSign({ body: rawBody, secret: TEST_PADDLE_WEBHOOK_SECRET });
	const url = `${ctx.serverUrl}/webhooks/paddle/${ctx.org.id}/sandbox`;
	return fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json", "paddle-signature": sig },
		body: rawBody,
	});
};
```

Note: the HMAC-signing helper (`paddleSign`) lives at `server/tests/helpers/paddleSign.ts` (created in Task 1). This file only contains fixture-payload-builder utilities and the `postPaddleWebhook` poster — never re-implement the signing logic locally.

If `TestContext` does not expose `serverUrl`, replace with the env var the rest of the test suite uses (grep `tests/utils` for `BASE_URL` / `serverUrl`). The exact wiring is reused from Task 1's webhook-signature-verification tests — same test secret, same helper pattern.

- [ ] **Step 3: Write the failing handler test**

Create `server/tests/scenarios/paddle/webhooks/subscription-created.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { CusProductStatus, ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { loadPaddleEvent } from "@tests/utils/paddleWebhookFixtures.js";
import { handlePaddleSubscriptionCreated } from "@/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated";
import type { SubscriptionCreatedEvent } from "@paddle/paddle-node-sdk";

describe("paddle/webhooks: subscription.created", () => {
	const customerId = "paddle-sub-created";
	const proProduct = products.base({
		id: "pro",
		items: [items.monthlyMessages({ includedUsage: 100 })],
	});

	test("activates the customer_product the attach created and writes the subscription row", async () => {
		const { ctx, customer } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});

		// The attach action stored the Paddle txn ID on processor.id.
		// We override the fixture's transaction_id to match.
		const cusProductBefore = (
			await ctx.db.query.customerProducts.findMany({
				where: (cp, { eq }) => eq(cp.internal_customer_id, customer.internal_id),
			})
		)[0];
		const paddleTxnId = cusProductBefore.processor?.id;
		expect(paddleTxnId).toBeTruthy();

		const event = (await loadPaddleEvent({
			name: "subscription.created",
			overrides: {
				data: {
					...JSON.parse(
						await Bun.file(
							`${import.meta.dir}/../../../fixtures/paddle/subscription.created.json`,
						).text(),
					).data,
					transaction_id: paddleTxnId,
				},
			},
		})) as SubscriptionCreatedEvent;

		await handlePaddleSubscriptionCreated({
			ctx: { ...ctx, org: ctx.org, env: "sandbox" } as any,
			subscription: event.data,
		});

		const cusProductAfter = (
			await ctx.db.query.customerProducts.findMany({
				where: (cp, { eq }) => eq(cp.id, cusProductBefore.id),
			})
		)[0];
		expect(cusProductAfter.status).toBe(CusProductStatus.Active);
		expect(cusProductAfter.processor).toEqual({
			type: "paddle",
			id: event.data.id,
		});
		expect(cusProductAfter.subscription_ids).toContain(event.data.id);

		const subscriptionRow = await ctx.db.query.subscriptions.findFirst({
			where: (sub, { eq }) => eq(sub.provider_id, event.data.id),
		});
		expect(subscriptionRow).toBeTruthy();
		expect(subscriptionRow?.provider_type).toBe("paddle");
		expect(subscriptionRow?.current_period_start).toBe(
			Math.floor(new Date("2026-05-10T12:00:00.000Z").getTime() / 1000),
		);
		expect(subscriptionRow?.current_period_end).toBe(
			Math.floor(new Date("2026-06-10T12:00:00.000Z").getTime() / 1000),
		);
	});
});
```

- [ ] **Step 4: Run the test and confirm it fails**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/subscription-created.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: failure — handler is still a stub, `processor.type` not updated, no subscription row.

- [ ] **Step 5: Widen CustomerProductProcessor.type if Task 4 didn't**

Read `shared/models/cusProductModels/cusProductTable.ts:17-20`. If `type` is still `'stripe' | 'revenuecat'`, change it:

```ts
export type CustomerProductProcessor = {
	type: "stripe" | "revenuecat" | "paddle";
	id: string;
};
```

If Task 4 already widened this, skip this step.

- [ ] **Step 6: Add the period parser helper**

Create `server/src/external/paddle/webhookHandlers/_helpers/parseSubscriptionPeriod.ts`:

```ts
import type { SubscriptionTimePeriodNotification } from "@paddle/paddle-node-sdk";

/**
 * Converts Paddle's ISO-8601 billing period to the Unix-seconds shape
 * autumn's `subscriptions.current_period_*` columns expect.
 */
export const parseSubscriptionPeriod = ({
	currentBillingPeriod,
}: {
	currentBillingPeriod: SubscriptionTimePeriodNotification | null;
}): { startSec: number | null; endSec: number | null } => {
	if (!currentBillingPeriod) return { startSec: null, endSec: null };
	return {
		startSec: Math.floor(new Date(currentBillingPeriod.startsAt).getTime() / 1000),
		endSec: Math.floor(new Date(currentBillingPeriod.endsAt).getTime() / 1000),
	};
};
```

- [ ] **Step 7: Implement the handler**

Replace `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated.ts` body:

```ts
import {
	CusProductStatus,
	customerProducts,
	type SubscriptionCreatedNotification,
	subscriptions,
} from "@autumn/shared";
import { eq, sql } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { generateId } from "@/utils/genUtils";
import { parseSubscriptionPeriod } from "./_helpers/parseSubscriptionPeriod";

export const handlePaddleSubscriptionCreated = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: SubscriptionCreatedNotification;
}): Promise<void> => {
	const { db, org, env, logger } = ctx;

	logger.info(
		`Paddle subscription.created: sub=${subscription.id} txn=${subscription.transactionId}`,
	);

	// 1. Locate the autumn cusProduct via the txn id stored at attach time.
	const matches = await db.query.customerProducts.findMany({
		where: (table, { eq, and }) =>
			and(
				eq(sql`${table.processor}->>'id'`, subscription.transactionId),
				eq(sql`${table.processor}->>'type'`, "paddle"),
			),
	});
	if (matches.length === 0) {
		logger.warn(
			`No customer_product found for paddle txn ${subscription.transactionId}; skipping`,
		);
		return;
	}
	if (matches.length > 1) {
		logger.warn(
			`Multiple customer_products matched paddle txn ${subscription.transactionId}; using first`,
		);
	}
	const cusProduct = matches[0];

	// 2. Mutate cusProduct: status → active, processor.id → subscription id,
	//    subscription_ids ← [subscription.id]. Use Date as ms for autumn columns.
	const startedAtMs = subscription.startedAt
		? new Date(subscription.startedAt).getTime()
		: Date.now();

	await db
		.update(customerProducts)
		.set({
			status: CusProductStatus.Active,
			processor: { type: "paddle", id: subscription.id },
			subscription_ids: [subscription.id],
			starts_at: startedAtMs,
			updated_at: Date.now(),
		})
		.where(eq(customerProducts.id, cusProduct.id));

	// 3. Insert/update a row in autumn's `subscriptions` table for paddle.
	const { startSec, endSec } = parseSubscriptionPeriod({
		currentBillingPeriod: subscription.currentBillingPeriod,
	});

	await db
		.insert(subscriptions)
		.values({
			id: generateId("sub"),
			org_id: org.id,
			env,
			provider_id: subscription.id,
			provider_type: "paddle",
			usage_features: [],
			current_period_start: startSec,
			current_period_end: endSec,
			created_at: Math.floor(Date.now() / 1000),
		})
		.onConflictDoNothing();
	// (no unique on provider_id yet; we tolerate dup-insert via dedup gate.)
};
```

`generateId('sub')` matches the existing `SubService.createSub` shape.

- [ ] **Step 8: Run the test and confirm it passes**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/subscription-created.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: PASS.

- [ ] **Step 9: Re-enable the router redelivery test from 5a**

Edit `server/tests/scenarios/paddle/webhooks/dedup-store.test.ts`: remove the `.skip` from the second test added in 5a step 10. Run:
`cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/dedup-store.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: both tests pass.

- [ ] **Step 10: Type-check**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E 'paddle|webhookHandlers|parseSubscriptionPeriod'`
Expected: zero new errors on touched files.

- [ ] **Step 11: Commit**

```bash
git add server/src/external/paddle/webhookHandlers/_helpers/parseSubscriptionPeriod.ts \
	server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated.ts \
	server/tests/utils/paddleWebhookFixtures.ts \
	server/tests/fixtures/paddle/subscription.created.json \
	server/tests/scenarios/paddle/webhooks/subscription-created.test.ts \
	server/tests/scenarios/paddle/webhooks/dedup-store.test.ts \
	shared/models/cusProductModels/cusProductTable.ts
git commit -m "feat(paddle): handle subscription.created webhook"
```

(If you skipped the cusProductTable widen because Task 4 did it, drop that path from `git add`.)

---

## Sub-task 5c: `subscription.updated` handler

**Why third:** Plan changes (price, cycle) need to propagate from Paddle into autumn's tables once the subscription is live.

**Field-mapping decisions (call them out — do not deviate without amending this plan):**

| Paddle field | Autumn target | Note |
| --- | --- | --- |
| `data.id` | `subscriptions.provider_id` | join key, must already exist |
| `data.status === 'canceled'` | mapped in 5d, NOT here | this handler ignores cancellation status |
| `data.currentBillingPeriod.startsAt` | `subscriptions.current_period_start` | Unix seconds |
| `data.currentBillingPeriod.endsAt` | `subscriptions.current_period_end` | Unix seconds |
| `data.items[*].price.id` | unused on updated path — only invoiced events change autumn `customer_prices`. Log if the set differs from the existing cusProduct's. | **Assumption** — full price re-binding lives in a future task; this handler logs a warning instead of silently mismatching. |
| `data.scheduledChange` | logged only | autumn doesn't reflect scheduled changes for paddle yet. Log structured `{ paddle_subscription_id, scheduled_action, effective_at }`. |
| `data.canceledAt` | `customer_products.canceled_at` (only if non-null) | Unix ms |

**Files:**
- Modify: `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionUpdated.ts`
- Create: `server/tests/fixtures/paddle/subscription.updated.price-change.json`
- Create: `server/tests/fixtures/paddle/subscription.updated.cycle-change.json`
- Test: `server/tests/scenarios/paddle/webhooks/subscription-updated.test.ts`

---

- [ ] **Step 1: Write the failing tests (price-change + cycle-change)**

Create `server/tests/scenarios/paddle/webhooks/subscription-updated.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { loadPaddleEvent } from "@tests/utils/paddleWebhookFixtures.js";
import { handlePaddleSubscriptionCreated } from "@/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated";
import { handlePaddleSubscriptionUpdated } from "@/external/paddle/webhookHandlers/handlePaddleSubscriptionUpdated";
import type {
	SubscriptionCreatedEvent,
	SubscriptionUpdatedEvent,
} from "@paddle/paddle-node-sdk";

describe("paddle/webhooks: subscription.updated", () => {
	const customerId = "paddle-sub-updated";
	const proProduct = products.base({
		id: "pro",
		items: [items.monthlyMessages({ includedUsage: 100 })],
	});

	const setupActiveSubscription = async (suffix: string) => {
		const id = `${customerId}-${suffix}`;
		const { ctx, customer } = await initScenario({
			customerId: id,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});
		const cp = (
			await ctx.db.query.customerProducts.findMany({
				where: (table, { eq }) => eq(table.internal_customer_id, customer.internal_id),
			})
		)[0];
		const created = (await loadPaddleEvent({
			name: "subscription.created",
			overrides: { data: { transaction_id: cp.processor!.id } as any },
		})) as SubscriptionCreatedEvent;
		await handlePaddleSubscriptionCreated({
			ctx: { ...ctx, env: "sandbox" } as any,
			subscription: created.data,
		});
		return { ctx, customer, cusProductId: cp.id, subscriptionId: created.data.id };
	};

	test("price change updates subscription row's period", async () => {
		const { ctx, subscriptionId } = await setupActiveSubscription("price");

		const updated = (await loadPaddleEvent({
			name: "subscription.updated.price-change",
			overrides: { data: { id: subscriptionId } as any },
		})) as SubscriptionUpdatedEvent;

		await handlePaddleSubscriptionUpdated({
			ctx: { ...ctx, env: "sandbox" } as any,
			subscription: updated.data,
		});

		const subRow = await ctx.db.query.subscriptions.findFirst({
			where: (sub, { eq }) => eq(sub.provider_id, subscriptionId),
		});
		expect(subRow?.current_period_start).toBe(
			Math.floor(new Date(updated.data.currentBillingPeriod!.startsAt).getTime() / 1000),
		);
	});

	test("cycle change updates the period_end", async () => {
		const { ctx, subscriptionId } = await setupActiveSubscription("cycle");

		const updated = (await loadPaddleEvent({
			name: "subscription.updated.cycle-change",
			overrides: { data: { id: subscriptionId } as any },
		})) as SubscriptionUpdatedEvent;

		await handlePaddleSubscriptionUpdated({
			ctx: { ...ctx, env: "sandbox" } as any,
			subscription: updated.data,
		});

		const subRow = await ctx.db.query.subscriptions.findFirst({
			where: (sub, { eq }) => eq(sub.provider_id, subscriptionId),
		});
		expect(subRow?.current_period_end).toBe(
			Math.floor(new Date(updated.data.currentBillingPeriod!.endsAt).getTime() / 1000),
		);
	});
});
```

- [ ] **Step 2: Build the two fixtures**

Create `server/tests/fixtures/paddle/subscription.updated.price-change.json` — identical to `subscription.created.json` but with `event_type: "subscription.updated"`, a fresh `event_id`/`notification_id`, and `data.items[0].price.unit_price.amount` bumped from `"1000"` to `"2000"`. Update `current_billing_period.starts_at` / `ends_at` to a window starting two weeks after the original start.

Create `server/tests/fixtures/paddle/subscription.updated.cycle-change.json` — same base, but switch `data.billing_cycle.interval` from `"month"` to `"year"`, set `data.items[0].price.billing_cycle.interval` to `"year"`, and extend `current_billing_period.ends_at` to one year after start.

Both files must keep the same `data.id` placeholder (e.g. `"sub_paddle_test_001"`) — the test overrides it at runtime.

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/subscription-updated.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: failure — handler is still a stub.

- [ ] **Step 4: Implement the handler**

Replace `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionUpdated.ts`:

```ts
import {
	customerProducts,
	type SubscriptionNotification,
	subscriptions,
} from "@autumn/shared";
import { eq } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { parseSubscriptionPeriod } from "./_helpers/parseSubscriptionPeriod";

export const handlePaddleSubscriptionUpdated = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: SubscriptionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(
		`Paddle subscription.updated: sub=${subscription.id} status=${subscription.status}`,
	);

	if (subscription.scheduledChange) {
		logger.info(
			`subscription.updated has scheduled change: action=${subscription.scheduledChange.action} effectiveAt=${subscription.scheduledChange.effectiveAt}`,
		);
	}

	const subscriptionRow = await db.query.subscriptions.findFirst({
		where: (sub, { eq }) => eq(sub.provider_id, subscription.id),
	});
	if (!subscriptionRow) {
		logger.warn(
			`subscription.updated: no autumn subscription for paddle id ${subscription.id}; skipping`,
		);
		return;
	}

	const { startSec, endSec } = parseSubscriptionPeriod({
		currentBillingPeriod: subscription.currentBillingPeriod,
	});
	await db
		.update(subscriptions)
		.set({
			current_period_start: startSec,
			current_period_end: endSec,
		})
		.where(eq(subscriptions.id, subscriptionRow.id));

	// Sync canceled_at on the cusProduct if Paddle delivered one.
	if (subscription.canceledAt) {
		await db
			.update(customerProducts)
			.set({
				canceled_at: new Date(subscription.canceledAt).getTime(),
				canceled: true,
				updated_at: Date.now(),
			})
			.where(eq(customerProducts.subscription_ids, [subscription.id] as any));
		// (drizzle's `array contains` would be cleaner — use the same SQL operator
		//  CusProductService.updateByStripeSubId uses: `arrayContains(...)`)
	}

	// Items / price binding are intentionally not mirrored here; log the diff.
	logger.debug(
		`subscription.updated items: ${subscription.items.map((i) => i.price?.id).join(",")}`,
	);
};
```

The `arrayContains` import note: replicate the import from `CusProductService.updateByStripeSubId` — `import { arrayContains } from "drizzle-orm";` and `where(arrayContains(customerProducts.subscription_ids, [subscription.id]))`. Update the implementation to use that operator before running tests.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/subscription-updated.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: PASS.

- [ ] **Step 6: Type-check**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E 'paddle|SubscriptionUpdated'`
Expected: zero new errors on touched files.

- [ ] **Step 7: Commit**

```bash
git add server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionUpdated.ts \
	server/tests/fixtures/paddle/subscription.updated.price-change.json \
	server/tests/fixtures/paddle/subscription.updated.cycle-change.json \
	server/tests/scenarios/paddle/webhooks/subscription-updated.test.ts
git commit -m "feat(paddle): handle subscription.updated webhook"
```

---

## Sub-task 5d: `subscription.canceled` handler

**Files:**
- Modify: `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCanceled.ts`
- Create: `server/tests/fixtures/paddle/subscription.canceled.json`
- Test: `server/tests/scenarios/paddle/webhooks/subscription-canceled.test.ts`

---

- [ ] **Step 1: Build the cancellation fixture**

Create `server/tests/fixtures/paddle/subscription.canceled.json` — same structure as `subscription.created.json` but:
- `event_type: "subscription.canceled"`
- fresh `event_id` / `notification_id`
- `data.status: "canceled"`
- `data.canceled_at: "2026-05-15T12:00:00.000Z"`
- `data.scheduled_change: null`
- Fixture's `data.id` is the placeholder; tests override it with the active subscription's id.

- [ ] **Step 2: Write the failing test**

Create `server/tests/scenarios/paddle/webhooks/subscription-canceled.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { CusProductStatus, ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { loadPaddleEvent } from "@tests/utils/paddleWebhookFixtures.js";
import { handlePaddleSubscriptionCreated } from "@/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated";
import { handlePaddleSubscriptionCanceled } from "@/external/paddle/webhookHandlers/handlePaddleSubscriptionCanceled";
import type {
	SubscriptionCreatedEvent,
	SubscriptionCanceledEvent,
} from "@paddle/paddle-node-sdk";

describe("paddle/webhooks: subscription.canceled", () => {
	test("marks the customer_product canceled and stamps canceled_at", async () => {
		const customerId = "paddle-sub-canceled";
		const proProduct = products.base({
			id: "pro",
			items: [items.monthlyMessages({ includedUsage: 100 })],
		});
		const { ctx, customer } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});
		const cp = (
			await ctx.db.query.customerProducts.findMany({
				where: (t, { eq }) => eq(t.internal_customer_id, customer.internal_id),
			})
		)[0];
		const created = (await loadPaddleEvent({
			name: "subscription.created",
			overrides: { data: { transaction_id: cp.processor!.id } as any },
		})) as SubscriptionCreatedEvent;
		await handlePaddleSubscriptionCreated({
			ctx: { ...ctx, env: "sandbox" } as any,
			subscription: created.data,
		});

		const canceled = (await loadPaddleEvent({
			name: "subscription.canceled",
			overrides: { data: { id: created.data.id } as any },
		})) as SubscriptionCanceledEvent;
		await handlePaddleSubscriptionCanceled({
			ctx: { ...ctx, env: "sandbox" } as any,
			subscription: canceled.data,
		});

		const after = (
			await ctx.db.query.customerProducts.findMany({
				where: (t, { eq }) => eq(t.id, cp.id),
			})
		)[0];
		expect(after.status).toBe(CusProductStatus.Expired);
		expect(after.canceled).toBe(true);
		expect(after.canceled_at).toBe(
			new Date("2026-05-15T12:00:00.000Z").getTime(),
		);
	});
});
```

- [ ] **Step 3: Run the test and confirm it fails**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/subscription-canceled.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: failure — handler is a stub.

- [ ] **Step 4: Implement the handler**

Replace `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCanceled.ts`:

```ts
import {
	CusProductStatus,
	customerProducts,
	type SubscriptionNotification,
} from "@autumn/shared";
import { arrayContains } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const handlePaddleSubscriptionCanceled = async ({
	ctx,
	subscription,
}: {
	ctx: AutumnContext;
	subscription: SubscriptionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(`Paddle subscription.canceled: sub=${subscription.id}`);

	const canceledAtMs = subscription.canceledAt
		? new Date(subscription.canceledAt).getTime()
		: Date.now();

	const updated = await db
		.update(customerProducts)
		.set({
			status: CusProductStatus.Expired,
			canceled: true,
			canceled_at: canceledAtMs,
			updated_at: Date.now(),
		})
		.where(arrayContains(customerProducts.subscription_ids, [subscription.id]))
		.returning({ id: customerProducts.id });

	if (updated.length === 0) {
		logger.warn(
			`subscription.canceled: no customer_product matched paddle sub ${subscription.id}`,
		);
	}
};
```

`CusProductStatus.Expired` is the canonical "ended" status (matches what Stripe's `subscription.deleted` writes — see `expireAndActivateCustomerProducts.ts`). If the parallel uses a different value, update the test to match.

- [ ] **Step 5: Run the test and confirm it passes**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/subscription-canceled.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: PASS.

- [ ] **Step 6: Type-check**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E 'SubscriptionCanceled'`
Expected: zero new errors on the touched file.

- [ ] **Step 7: Commit**

```bash
git add server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCanceled.ts \
	server/tests/fixtures/paddle/subscription.canceled.json \
	server/tests/scenarios/paddle/webhooks/subscription-canceled.test.ts
git commit -m "feat(paddle): handle subscription.canceled webhook"
```

---

## Sub-task 5e: `transaction.completed` handler

**Why this and 5f are separate sub-tasks:** they share an `upsertPaddleInvoice` helper that lands in 5e, but each handler has distinct responsibilities for `status`. Separate commits make the dedup-across-events behaviour easier to bisect.

**Files:**
- Create: `server/src/external/paddle/webhookHandlers/_helpers/upsertPaddleInvoice.ts`
- Modify: `server/src/external/paddle/webhookHandlers/handlePaddleTransactionCompleted.ts`
- Create: `server/tests/fixtures/paddle/transaction.completed.json`
- Test: `server/tests/scenarios/paddle/webhooks/transaction-completed.test.ts`

---

- [ ] **Step 1: Build the fixture**

Create `server/tests/fixtures/paddle/transaction.completed.json`:

```json
{
	"event_id": "evt_test_txn_completed_001",
	"notification_id": "ntf_test_txn_completed_001",
	"event_type": "transaction.completed",
	"occurred_at": "2026-05-10T12:00:30.000Z",
	"data": {
		"id": "txn_paddle_test_001",
		"status": "completed",
		"customer_id": "ctm_paddle_test_001",
		"address_id": "add_paddle_test_001",
		"business_id": null,
		"custom_data": null,
		"currency_code": "USD",
		"origin": "web",
		"subscription_id": "sub_paddle_test_001",
		"invoice_id": "inv_paddle_test_001",
		"invoice_number": "1001",
		"collection_mode": "automatic",
		"discount_id": null,
		"billing_details": null,
		"billing_period": {
			"starts_at": "2026-05-10T12:00:00.000Z",
			"ends_at": "2026-06-10T12:00:00.000Z"
		},
		"items": [],
		"details": {
			"tax_rates_used": [],
			"totals": {
				"subtotal": "1000",
				"discount": "0",
				"tax": "0",
				"total": "1000",
				"credit": "0",
				"credit_to_balance": "0",
				"balance": "0",
				"grand_total": "1000",
				"grand_total_tax": "0",
				"fee": null,
				"earnings": null,
				"currency_code": "USD"
			},
			"adjusted_totals": null,
			"payout_totals": null,
			"adjusted_payout_totals": null,
			"line_items": []
		},
		"payments": [],
		"checkout": { "url": "https://sandbox-checkout.paddle.com/test/cmp" },
		"created_at": "2026-05-10T12:00:00.000Z",
		"updated_at": "2026-05-10T12:00:30.000Z",
		"billed_at": "2026-05-10T12:00:30.000Z",
		"revised_at": null
	}
}
```

- [ ] **Step 2: Write the failing test**

Create `server/tests/scenarios/paddle/webhooks/transaction-completed.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { ProcessorType, invoices, InvoiceStatus } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { loadPaddleEvent } from "@tests/utils/paddleWebhookFixtures.js";
import { handlePaddleTransactionCompleted } from "@/external/paddle/webhookHandlers/handlePaddleTransactionCompleted";
import { eq } from "drizzle-orm";
import type { TransactionCompletedEvent } from "@paddle/paddle-node-sdk";

describe("paddle/webhooks: transaction.completed", () => {
	test("inserts an invoice with paddle processor_type and provider_id", async () => {
		const customerId = "paddle-txn-completed";
		const proProduct = products.base({
			id: "pro",
			items: [items.monthlyMessages({ includedUsage: 100 })],
		});
		const { ctx } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});

		const event = (await loadPaddleEvent({
			name: "transaction.completed",
		})) as TransactionCompletedEvent;
		await handlePaddleTransactionCompleted({
			ctx: { ...ctx, env: "sandbox" } as any,
			transaction: event.data,
		});

		const inv = await ctx.db.query.invoices.findFirst({
			where: eq(invoices.provider_id, event.data.id),
		});
		expect(inv).toBeTruthy();
		expect(inv?.processor_type).toBe(ProcessorType.Paddle);
		expect(inv?.total).toBe(1000);
		expect(inv?.currency).toBe("usd");
		expect(inv?.status).toBe(InvoiceStatus.Open);
	});

	test("redelivery does not duplicate the invoice row", async () => {
		const customerId = "paddle-txn-completed-dup";
		const proProduct = products.base({
			id: "pro",
			items: [items.monthlyMessages({ includedUsage: 100 })],
		});
		const { ctx } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});
		const event = (await loadPaddleEvent({
			name: "transaction.completed",
		})) as TransactionCompletedEvent;
		await handlePaddleTransactionCompleted({
			ctx: { ...ctx, env: "sandbox" } as any,
			transaction: event.data,
		});
		await handlePaddleTransactionCompleted({
			ctx: { ...ctx, env: "sandbox" } as any,
			transaction: event.data,
		});

		const allRows = await ctx.db
			.select()
			.from(invoices)
			.where(eq(invoices.provider_id, event.data.id));
		expect(allRows.length).toBe(1);
	});
});
```

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/transaction-completed.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: failure — handler is a stub.

- [ ] **Step 4: Implement the upsert helper**

Create `server/src/external/paddle/webhookHandlers/_helpers/upsertPaddleInvoice.ts`:

```ts
import {
	type InsertInvoice,
	invoices,
	InvoiceStatus,
	ProcessorType,
	type TransactionNotification,
} from "@autumn/shared";
import { eq } from "drizzle-orm";
import type { DrizzleCli } from "@/db/initDrizzle.js";
import { generateId } from "@/utils/genUtils";

/**
 * Idempotently writes a single autumn invoices row keyed by provider_id.
 * Both transaction.completed and transaction.paid funnel through here.
 */
export const upsertPaddleInvoice = async ({
	db,
	internalCustomerId,
	transaction,
	status,
}: {
	db: DrizzleCli;
	internalCustomerId: string;
	transaction: TransactionNotification;
	status: InvoiceStatus;
}): Promise<void> => {
	const totalMinorUnits = Number(transaction.details?.totals?.total ?? "0");
	const currency = transaction.currencyCode.toLowerCase();

	const existing = await db.query.invoices.findFirst({
		where: eq(invoices.provider_id, transaction.id),
	});

	if (existing) {
		await db
			.update(invoices)
			.set({
				status,
				total: totalMinorUnits,
				amount_paid:
					status === InvoiceStatus.Paid
						? totalMinorUnits
						: existing.amount_paid,
				hosted_invoice_url: transaction.checkout?.url ?? existing.hosted_invoice_url,
			})
			.where(eq(invoices.id, existing.id));
		return;
	}

	const insert: InsertInvoice = {
		id: generateId("inv"),
		internal_customer_id: internalCustomerId,
		stripe_id: transaction.id, // legacy unique column; reuse the paddle txn id
		processor_type: ProcessorType.Paddle,
		provider_id: transaction.id,
		status,
		total: totalMinorUnits,
		amount_paid: status === InvoiceStatus.Paid ? totalMinorUnits : null,
		currency,
		hosted_invoice_url: transaction.checkout?.url ?? null,
		discounts: [],
		items: [],
		product_ids: [],
		internal_product_ids: [],
	};
	await db.insert(invoices).values(insert);
};
```

`stripe_id` is `notNull` and uniquely indexed in the table; reusing the paddle txn id keeps the legacy constraint happy without leaking semantics.

- [ ] **Step 5: Implement the handler**

Replace `server/src/external/paddle/webhookHandlers/handlePaddleTransactionCompleted.ts`:

```ts
import { InvoiceStatus, type TransactionNotification } from "@autumn/shared";
import { eq } from "drizzle-orm";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { upsertPaddleInvoice } from "./_helpers/upsertPaddleInvoice";

export const handlePaddleTransactionCompleted = async ({
	ctx,
	transaction,
}: {
	ctx: AutumnContext;
	transaction: TransactionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(`Paddle transaction.completed: txn=${transaction.id}`);

	if (!transaction.customerId) {
		logger.warn(`transaction.completed without customerId; skipping`);
		return;
	}

	const customer = await db.query.customers.findFirst({
		where: (c, { sql }) =>
			sql`${c.processor}->>'id' = ${transaction.customerId} AND ${c.processor}->>'type' = 'paddle'`,
	});
	if (!customer) {
		logger.warn(
			`transaction.completed: no autumn customer for paddle ${transaction.customerId}; skipping`,
		);
		return;
	}

	await upsertPaddleInvoice({
		db,
		internalCustomerId: customer.internal_id,
		transaction,
		status: InvoiceStatus.Open,
	});
};
```

- [ ] **Step 6: Run the tests and confirm they pass**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/transaction-completed.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: both tests PASS.

- [ ] **Step 7: Type-check**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E 'TransactionCompleted|upsertPaddleInvoice'`
Expected: zero new errors on touched files.

- [ ] **Step 8: Commit**

```bash
git add server/src/external/paddle/webhookHandlers/_helpers/upsertPaddleInvoice.ts \
	server/src/external/paddle/webhookHandlers/handlePaddleTransactionCompleted.ts \
	server/tests/fixtures/paddle/transaction.completed.json \
	server/tests/scenarios/paddle/webhooks/transaction-completed.test.ts
git commit -m "feat(paddle): handle transaction.completed webhook"
```

---

## Sub-task 5f: `transaction.paid` handler (with cross-event dedup test)

**Why last:** This handler depends on `upsertPaddleInvoice` from 5e, and its primary acceptance criterion is "completed THEN paid for the same txn results in exactly one row, status=paid". That's the test that locks down the cross-event dedup contract.

**Files:**
- Modify: `server/src/external/paddle/webhookHandlers/handlePaddleTransactionPaid.ts`
- Create: `server/tests/fixtures/paddle/transaction.paid.json`
- Test: `server/tests/scenarios/paddle/webhooks/transaction-paid.test.ts`
- Optional: `server/tests/fixtures/paddle/_recorded/full-flow.json` for the e2e test below

---

- [ ] **Step 1: Build the fixture**

Create `server/tests/fixtures/paddle/transaction.paid.json` — same body as `transaction.completed.json` but:
- `event_type: "transaction.paid"`
- fresh `event_id` / `notification_id`
- `data.status: "paid"` (per Paddle's TransactionStatus enum)
- `data.payments: [{...}]` populated with a sandbox payment-attempt structure (any minimal valid record — the handler does not yet read it)
- Same `data.id` (`txn_paddle_test_001`) so the cross-event test asserts dedup against the same provider_id.

- [ ] **Step 2: Write the failing tests**

Create `server/tests/scenarios/paddle/webhooks/transaction-paid.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import {
	invoices,
	InvoiceStatus,
	ProcessorType,
} from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";
import { loadPaddleEvent } from "@tests/utils/paddleWebhookFixtures.js";
import { handlePaddleTransactionCompleted } from "@/external/paddle/webhookHandlers/handlePaddleTransactionCompleted";
import { handlePaddleTransactionPaid } from "@/external/paddle/webhookHandlers/handlePaddleTransactionPaid";
import { eq } from "drizzle-orm";
import type {
	TransactionCompletedEvent,
	TransactionPaidEvent,
} from "@paddle/paddle-node-sdk";

describe("paddle/webhooks: transaction.paid", () => {
	test("paid alone inserts an invoice with status=paid", async () => {
		const customerId = "paddle-txn-paid-only";
		const proProduct = products.base({
			id: "pro",
			items: [items.monthlyMessages({ includedUsage: 100 })],
		});
		const { ctx } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});
		const event = (await loadPaddleEvent({
			name: "transaction.paid",
		})) as TransactionPaidEvent;
		await handlePaddleTransactionPaid({
			ctx: { ...ctx, env: "sandbox" } as any,
			transaction: event.data,
		});

		const inv = await ctx.db.query.invoices.findFirst({
			where: eq(invoices.provider_id, event.data.id),
		});
		expect(inv?.status).toBe(InvoiceStatus.Paid);
		expect(inv?.amount_paid).toBe(1000);
	});

	test("completed then paid produces ONE row with status=paid", async () => {
		const customerId = "paddle-txn-completed-then-paid";
		const proProduct = products.base({
			id: "pro",
			items: [items.monthlyMessages({ includedUsage: 100 })],
		});
		const { ctx } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [s.attach({ productId: "pro" })],
		});

		const completed = (await loadPaddleEvent({
			name: "transaction.completed",
		})) as TransactionCompletedEvent;
		await handlePaddleTransactionCompleted({
			ctx: { ...ctx, env: "sandbox" } as any,
			transaction: completed.data,
		});
		const paid = (await loadPaddleEvent({
			name: "transaction.paid",
		})) as TransactionPaidEvent;
		await handlePaddleTransactionPaid({
			ctx: { ...ctx, env: "sandbox" } as any,
			transaction: paid.data,
		});

		const rows = await ctx.db
			.select()
			.from(invoices)
			.where(eq(invoices.provider_id, paid.data.id));
		expect(rows.length).toBe(1);
		expect(rows[0].status).toBe(InvoiceStatus.Paid);
		expect(rows[0].amount_paid).toBe(1000);
	});
});
```

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/transaction-paid.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: failure — handler is still a stub.

- [ ] **Step 4: Implement the handler**

Replace `server/src/external/paddle/webhookHandlers/handlePaddleTransactionPaid.ts`:

```ts
import { InvoiceStatus, type TransactionNotification } from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";
import { upsertPaddleInvoice } from "./_helpers/upsertPaddleInvoice";

export const handlePaddleTransactionPaid = async ({
	ctx,
	transaction,
}: {
	ctx: AutumnContext;
	transaction: TransactionNotification;
}): Promise<void> => {
	const { db, logger } = ctx;
	logger.info(`Paddle transaction.paid: txn=${transaction.id}`);

	if (!transaction.customerId) {
		logger.warn(`transaction.paid without customerId; skipping`);
		return;
	}

	const customer = await db.query.customers.findFirst({
		where: (c, { sql }) =>
			sql`${c.processor}->>'id' = ${transaction.customerId} AND ${c.processor}->>'type' = 'paddle'`,
	});
	if (!customer) {
		logger.warn(
			`transaction.paid: no autumn customer for paddle ${transaction.customerId}; skipping`,
		);
		return;
	}

	await upsertPaddleInvoice({
		db,
		internalCustomerId: customer.internal_id,
		transaction,
		status: InvoiceStatus.Paid,
	});
};
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks/transaction-paid.test.ts --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: both tests PASS.

- [ ] **Step 6: Run the entire paddle webhook test suite**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/webhooks --timeout 0 --preload ./tests/setup-integration-tests.ts`
Expected: every test green across all five handlers + dedup store.

- [ ] **Step 7: Type-check the touched files**

Run: `cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E 'paddle/webhookHandlers'`
Expected: zero new errors mentioning the paddle handlers.

- [ ] **Step 8: Optional — capture a recorded e2e fixture**

If the localtunnel container is running and a sandbox account is configured, capture one real `subscription.created` payload, redact per the conventions section, save to `server/tests/fixtures/paddle/_recorded/full-flow.json`. Skip this step if sandbox setup is unavailable; the synthesized fixtures already cover the deterministic behaviour.

- [ ] **Step 9: Commit**

```bash
git add server/src/external/paddle/webhookHandlers/handlePaddleTransactionPaid.ts \
	server/tests/fixtures/paddle/transaction.paid.json \
	server/tests/scenarios/paddle/webhooks/transaction-paid.test.ts
# Add the recorded fixture only if you captured it
if [ -f server/tests/fixtures/paddle/_recorded/full-flow.json ]; then
	git add server/tests/fixtures/paddle/_recorded/full-flow.json
fi
git commit -m "feat(paddle): handle transaction.paid webhook with cross-event dedup"
```

---

## Self-review

**1. Spec coverage:**
- Subscription.created → 5b
- Subscription.updated → 5c
- Subscription.canceled → 5d
- Transaction.completed → 5e
- Transaction.paid → 5f
- Idempotency / dedup → 5a (table + helper + router gate); cross-event dedup verified in 5f.
- Per-handler integration test using fixture payload → each of 5b-5f.
- "Re-delivering same event is a no-op" → 5a's router test + 5e's redelivery test + 5f's completed-then-paid test.
- Mention of fixture-capture conventions → "Fixture-capture conventions" section.

**2. Placeholder scan:** no "TBD", no "fill in", no generic "add error handling". Each handler step contains the actual code. Field-mapping decisions for `subscription.updated` are explicit (table at the top of 5c).

**3. Type/name consistency:**
- `customerProducts.processor` shape `{ type: 'paddle', id: <id> }` is used identically in 5b and 5c.
- `subscriptions.provider_id` / `provider_type: 'paddle'` is consistent in 5b, 5c.
- `invoices.provider_id` is the dedup key in 5e and 5f; `processor_type: ProcessorType.Paddle` is used in both.
- `markPaddleEventProcessed` signature `({ db, notificationId, eventType, orgId })` is identical across 5a's helper and the router gate.
- `loadPaddleEvent` / `postPaddleWebhook` signatures match across all per-handler tests.

**4. Open assumptions called out in the plan:**
- Task 4 widened `CustomerProductProcessor.type` to include `'paddle'`. If not, 5b step 5 does it.
- `customers.processor` carries `{ type: 'paddle', id: <ctm_…> }` (Task 2 decision).
- Task 1's webhook router attaches `org` to `ctx` via `c.set("ctx", { ...ctx, org })` immediately after `OrgService.getWithFeatures`. Sub-task 5a's dedup gate reads it via `c.get("ctx")`.

These are the only forward-references; everything else inside this plan is self-contained.

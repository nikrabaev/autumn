# Paddle Purchase Flow Implementation Plan

> **For agentic workers:** This is a **high-level / hierarchical** plan. Each task here describes a coherent slice of work. **For each task, you MUST:**
>
> 1. Invoke the `superpowers:writing-plans` skill to produce a fine-grained TDD plan for that one task only — saved to `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/<task-NN-slug>.md`.
> 2. Drive that fine-grained plan with `superpowers:subagent-driven-development` (fresh subagent per step + two-stage review).
> 3. Only after the task is fully complete (all steps green, all commits landed, code-reviewer signs off) move to the next task.
>
> Do not skip the per-task planning step — the level of detail in this document is intentionally short, and each task is large enough that ad-hoc execution will go wrong.
>
> Steps in the per-task plans use the standard checkbox (`- [ ]`) convention.

**Goal:** Take the existing scaffolded Paddle integration on `nikrabaev/paddle-support-rebased` from "configurable but non-functional" to "a real Paddle sandbox purchase completes end-to-end with autumn correctly persisting subscription/invoice state."

**Architecture:** Paddle integration uses the V2 provider abstraction (`server/src/internal/billing/v2/providers/paddle/*`) on the server side and the official `@paddle/paddle-node-sdk` for API + webhook calls. The frontend uses `@paddle/paddle-js` to render Paddle's inline overlay checkout. Webhook delivery from Paddle to the local server flows through the existing `localtunnel` container in `docker-compose.unix.yml`. Per-org Paddle credentials are stored in `organizations.paddle_config` (already implemented).

**Tech Stack:**
- Server: Bun, Hono, Drizzle, `@paddle/paddle-node-sdk@^3.6.1`
- Frontend (autumn dashboard): React + Vite (`vite/src/views/developer/configure-paddle/*`)
- Frontend (demo at `~/autumn-demo/frontend`): React + Vite + `@paddle/paddle-js` (to be added)
- Local infra: docker-compose.unix.yml (already running redis-stack, elasticmq, localtunnel)
- DB: Postgres / Supabase (drizzle-kit migrations under `shared/drizzle/`)

**Branch:** `nikrabaev/paddle-support-rebased`. Do all work on this branch unless a task explicitly creates a child branch for review.

---

## Current State (audit, 2026-05-10)

What's already done and verified working:
- Per-org Paddle config stored on `organizations.paddle_config` (live + sandbox keys + webhook secrets); UI at `vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx` saves them via `POST /v1/organization/paddle`.
- Provider registry (`server/src/internal/billing/v2/providers/providerRegistry.ts`) returns Paddle when `org.billing_provider === 'paddle'`.
- BillingProviderSelector UI (`vite/src/views/developer/billing-provider/BillingProviderSelector.tsx`) lets the user toggle the active provider when both are connected.
- `orgDisableStripeWrites()` returns `true` for Paddle orgs (`shared/utils/orgUtils/convertOrgUtils.ts`), so attach setup short-circuits Stripe context fetch.
- Webhook router is mounted: `POST /webhooks/paddle/:orgId/:env` in `server/src/external/paddle/paddleWebhookRouter.ts`.
- Paddle SDK 3.6.1 is installed in both `server` and `shared` workspaces.
- `attach` against a Paddle org returns 200 (no Stripe error), but `paymentUrl: null` because the checkout action is a stub.

What's missing — the scope of this plan:
1. Webhook signature verification (currently a `TODO` comment; webhooks are accepted unverified).
2. `paddle_price_id` mapping from autumn `Price` → Paddle price object, exposed in the plan editor.
3. Paddle customer create + persist + lookup during attach (the current code reads `providerContext.paddleCustomer?.id ?? ""` — empty fallback).
4. Real checkout URL: replace the stub action with `paddle.transactions.create()` and return the `checkout.url` as `paymentUrl` in the attach response.
5. Webhook handlers (`handlePaddleSubscriptionCreated`, `Updated`, `Canceled`, `TransactionCompleted`, `TransactionPaid`) — currently empty stubs. Without these, paying customers get nothing on autumn's side.
6. `@paddle/paddle-js` integration in `~/autumn-demo/frontend` to actually open the checkout from the `paymentUrl` autumn returns.
7. End-to-end smoke test against the Paddle sandbox.

---

## Task 1: Paddle webhook signature verification

**Why this first:** Tasks 5 (webhook handlers) and 7 (e2e) rely on a trustworthy webhook surface. Even in sandbox, leaving signature verification off invites accidental cross-tenant pollution if multiple devs share a tunnel domain.

**Scope:**
- Replace the `// TODO: Verify webhook signature using getPaddleWebhookSecret` comment in `server/src/external/paddle/paddleWebhookRouter.ts` with real verification using the Paddle SDK's `paddle.webhooks.unmarshal(rawBody, secret, signatureHeader)` (or `verify()` / equivalent depending on SDK 3.6.1's actual API — check `node_modules/@paddle/paddle-node-sdk/dist/types/notifications/` to confirm).
- Webhook secret comes from `getPaddleWebhookSecret({ organization, env })` (already implemented in `server/src/external/paddle/paddleClient.ts`).
- The `:orgId/:env` path params are how the org+env are derived; confirm the route handler resolves the correct org context before fetching the secret.
- Reject with `401` on signature mismatch, `400` on missing/malformed signature header. Log structured warnings (no request body in the log).
- Cover both event delivery paths Paddle uses: `Paddle-Signature` header format `ts=...;h1=...`.

**Files in scope (read/modify):**
- `server/src/external/paddle/paddleWebhookRouter.ts` — primary
- `server/src/external/paddle/paddleClient.ts` — `getPaddleWebhookSecret` (already exists; do not modify unless a bug surfaces)
- `node_modules/@paddle/paddle-node-sdk/dist/types/notifications/` — read-only reference for the verification API surface
- New tests under `server/tests/scenarios/paddle/webhooks/` — at minimum: valid signature → 200, invalid signature → 401, missing header → 400, sandbox+live secret resolution.

**Acceptance:**
- Sending a webhook with a forged signature returns 401 and does not invoke any handler.
- Sending a real Paddle sandbox webhook (recorded fixture) returns 200 and invokes the matching handler with the parsed `EventNotification`.
- All new tests pass under `bun test` (or whatever the project's test runner is — check `server/package.json` "test" script).

**Action for the executing agent:**
1. Invoke `superpowers:writing-plans` with input "Implement Paddle webhook signature verification per Task 1 of `docs/superpowers/plans/2026-05-10-paddle-purchase-flow.md`." Save the resulting fine-grained plan to `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-01-webhook-signature-verification.md`.
2. Use `superpowers:subagent-driven-development` to execute that fine-grained plan.
3. Mark this task complete only when the acceptance criteria are met, the code-reviewer agent signs off, and the changes are committed.

- [ ] Task 1 complete

---

## Task 2: Paddle customer create + persist + lookup

**Why second:** Required by Task 4 (real checkout URL) and Task 5 (webhook subscription handlers). Without a Paddle customer ID, the SDK cannot create transactions or correlate subscriptions back to autumn customers.

**Scope:**
- When `attach` runs for a Paddle org, derive or create the Paddle customer for the autumn `customer`. Search before create: call `paddle.customers.list({ email })`; if a result is found, reuse its ID; otherwise call `paddle.customers.create({ email, name })`.
- Persist the resulting Paddle customer ID on the autumn customer. The recommended location is `customers.processor` (jsonb) — extend the existing shape used for Stripe (`{ id: 'cus_...', type: 'stripe' }`) to also carry a `paddle` key. Decide on a single canonical shape during the per-task planning step (do not invent two parallel shapes).
- Populate `billingContext.providerContext.paddleCustomer` so `buildPaddleCheckoutAction.ts:43` and the parallel subscription action see the real ID instead of `""`.
- Idempotent: re-running attach for the same customer must not create duplicates and must never call `customers.create` if a stored ID already exists.
- A drizzle migration is **not** expected if `customers.processor` is already a jsonb — just write to it. Check before generating one.

**Files in scope (read/modify):**
- `server/src/internal/billing/v2/providers/paddle/setup/setupPaddleBillingContext.ts` — likely needs to be created (mirror `setupStripeBillingContext.ts`)
- `server/src/internal/billing/v2/actions/attach/setup/setupAttachBillingContext.ts` — gate on `getOrgProviderType` and call paddle setup when paddle, stripe setup when stripe
- `server/src/external/paddle/customers/operations/` — already exists in the user's branch; check what's there before adding new files
- `shared/models/cusModels/` — read-only reference for customer shape
- New tests in `server/tests/scenarios/paddle/customers/`

**Acceptance:**
- New autumn customer + first attach → exactly one `paddle.customers.create` call against the SDK (asserted via mock/spy); the returned ID is persisted on the autumn customer.
- Second attach for the same customer → zero `customers.create` calls, ID read from storage.
- A customer who already exists in Paddle (matched by email) → reused, not duplicated.
- The `billingContext.providerContext.paddleCustomer.id` is non-empty after `setupAttachBillingContext` runs for a Paddle org.

**Action for the executing agent:**
1. Invoke `superpowers:writing-plans` for "Implement Paddle customer create+lookup per Task 2 of the parent plan." Save to `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-02-paddle-customer-create-lookup.md`.
2. Use `superpowers:subagent-driven-development` to execute.
3. Code-reviewer sign-off + acceptance criteria green before moving on.

- [ ] Task 2 complete

---

## Task 3: `paddle_price_id` mapping on plan items

**Why third:** Required by Task 4. Autumn plan items currently have no link to Paddle price objects, so the checkout action can't pick up real Paddle price IDs from the plan.

**Scope:**
- Decide where to store the mapping. Two viable options — the per-task plan must pick one and document the choice:
  - **Option A** (smaller blast radius): store under `prices.config` jsonb as `paddle_price_id` (and optionally `sandbox_paddle_price_id`). The action builder already reads `price.config.paddle_price_id`, so this is the path of least resistance.
  - **Option B** (cleaner long-term): a dedicated `paddle_price_id text` column on the `prices` table, plus an env-aware indirection.
- Recommend Option A unless the per-task planner finds a reason to do otherwise.
- Add a Paddle price ID input next to each price in the plan editor UI. Find the existing plan editor (likely `vite/src/views/developer/...` or `vite/src/views/products/...`) and follow that file's existing pattern for adding a config field. Field is optional and only appears when the org's `billing_provider === 'paddle'` (or always — the per-task planner picks).
- Validate on save: when a non-empty `paddle_price_id` is submitted, call `paddle.prices.get(id)` to confirm it exists in the org's Paddle account; reject save on 404.
- Tests: a save with valid Paddle price ID succeeds; with invalid → 400 with a clear error.

**Files in scope (read/modify):**
- `vite/src/views/products/...` (locate the actual plan/price editor in the rebased codebase)
- A new server-side validation helper, e.g. `server/src/external/paddle/prices/validatePaddlePriceId.ts`
- Plan/price update handler — wire the validation in
- `shared/api/products/items/apiPlanItemV1.ts` or wherever the price item schema lives — extend the `config` shape's TypeScript type

**Acceptance:**
- A plan with a valid Paddle price ID saves; reading the plan back returns the value.
- A plan with an invalid Paddle price ID returns a 400 with a message naming the offending price.
- The plan editor UI shows the field and round-trips the value.

**Action for the executing agent:**
1. `superpowers:writing-plans` → `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-03-paddle-price-id-mapping.md`.
2. `superpowers:subagent-driven-development` to execute.
3. Sign-off + acceptance.

- [ ] Task 3 complete

---

## Task 4: Real checkout URL via `paddle.transactions.create`

**Why fourth:** Tasks 2 and 3 give us the customer and the price IDs. Now the `attach` response can return a real Paddle checkout URL.

**Scope:**
- Replace the stub `buildPaddleCheckoutAction` (`server/src/internal/billing/v2/providers/paddle/actionBuilders/buildPaddleCheckoutAction.ts`) and its execution path so that when an attach for a Paddle org needs a checkout, the server calls `paddle.transactions.create({ items, customer_id, collection_mode: 'automatic' })` (or whichever mode is appropriate for the autumn-billing-cycle semantics).
- Return the resulting transaction's `checkout.url` (Paddle generates this when `collection_mode: 'automatic'`) as the autumn `paymentUrl` in the attach response, mirroring the Stripe Checkout return path.
- Persist the transaction ID on the resulting autumn `customer_product` record so the webhook in Task 5 can correlate. Use `customer_products.processor.id` (existing field used for Stripe subscription IDs).
- If the attach is for a free transition (no items with paid prices), do **not** create a transaction; return `paymentUrl: null` exactly like the Stripe path.
- Tests: paid attach creates a transaction (mock SDK), returns `paymentUrl`. Free attach returns `paymentUrl: null` and does not call the SDK.

**Files in scope:**
- `server/src/internal/billing/v2/providers/paddle/actionBuilders/buildPaddleCheckoutAction.ts`
- `server/src/internal/billing/v2/providers/paddle/execute/executePaddleCheckoutAction.ts` (likely needs creating; check the Stripe parallel)
- `server/src/internal/billing/v2/providers/paddle/paddleBillingProvider.ts` — wire the new action into the provider's `evaluateBillingPlan` / `executeBillingPlan`
- `server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts` — confirm Paddle transaction URL surfaces as `paymentUrl`
- New tests under `server/tests/scenarios/paddle/checkout/`

**Acceptance:**
- `POST /v1/billing.attach` for a Paddle org with a paid plan returns `{ ..., paymentUrl: "https://sandbox-checkout.paddle.com/..." }`.
- The autumn `customer_product` row inserted for that attach has the Paddle transaction ID stored on it.
- Free-plan attach for a Paddle org returns `paymentUrl: null` and does not call `paddle.transactions.create`.

**Action for the executing agent:**
1. `superpowers:writing-plans` → `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-04-paddle-checkout-url.md`.
2. `superpowers:subagent-driven-development`.
3. Sign-off + acceptance.

- [ ] Task 4 complete

---

## Task 5: Implement Paddle webhook handlers

**Why fifth:** This is the part that closes the loop. Without it, a buyer pays Paddle and autumn has no record. All five handlers (`subscription.created`, `subscription.updated`, `subscription.canceled`, `transaction.completed`, `transaction.paid`) are currently empty stubs.

**Scope per handler:**

- **`handlePaddleSubscriptionCreated`** (most important): given the Paddle `Subscription`, find the autumn `customer_product` that was inserted by the attach (correlation key: the transaction ID stored in Task 4 → look up via `subscription.transactionId`). Set its status to `active`, write the Paddle subscription ID, the `started_at` / `current_period_start` / `current_period_end` from the event. Persist subscriptions in autumn's `subscriptions` table (already used for Stripe — extend the schema if needed for paddle metadata).

- **`handlePaddleSubscriptionUpdated`**: reflect plan changes (price changes, cycle changes) onto the autumn `customer_product` and `subscriptions` rows. The exact mapping depends on what Paddle delivers in the event — work it out during the per-task planning step using fixtures.

- **`handlePaddleSubscriptionCanceled`**: mark the autumn `customer_product` status as `canceled`, set `canceled_at`. Mirror the Stripe cancel path.

- **`handlePaddleTransactionCompleted` / `handlePaddleTransactionPaid`**: write an autumn `invoices` row with the right `processor_type: 'paddle'`, `provider_id: <paddle transaction id>`, `total`, `currency`, `status`, `hosted_invoice_url` (Paddle calls this `invoice_pdf` or similar). Avoid double-writes — these two events can both fire for the same transaction; dedupe by `provider_id`.

**Pattern to follow:** the Stripe webhook handlers under `server/src/external/stripe/webhookHandlers/` are the reference implementation. Mirror their structure (lookup → mutate → write → log).

**Idempotency:** Paddle retries webhooks. Every handler must be idempotent — re-delivery of the same event should be a no-op, not a duplicate insert. Use the Paddle event `notification_id` as the dedup key, store seen IDs in a small table or in-memory LRU.

**Files in scope:**
- `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCreated.ts` — currently a stub; rewrite
- `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionUpdated.ts` — same
- `server/src/external/paddle/webhookHandlers/handlePaddleSubscriptionCanceled.ts` — same
- `server/src/external/paddle/webhookHandlers/handlePaddleTransactionCompleted.ts` — same
- `server/src/external/paddle/webhookHandlers/handlePaddleTransactionPaid.ts` — same
- `shared/models/cusModels/invoiceModels/invoiceTable.ts` — already has `processor_type` + `provider_id` from the rebase resolution; verify and use
- Fixtures under `server/tests/fixtures/paddle/` — capture real sandbox webhook payloads to drive tests
- Tests under `server/tests/scenarios/paddle/webhooks/` — one per handler, plus an end-to-end "attach → simulate `subscription.created` → customer_product is active" test

**Acceptance:**
- For each of the 5 handlers, an integration test using a fixture payload produces the expected DB state.
- Re-delivering the same event is a no-op (no duplicate rows, no errors).
- Manual sandbox test: complete a real Paddle sandbox checkout → receive the `subscription.created` webhook → autumn `customer_products` shows `status: active` with `processor.id` set to the Paddle subscription ID.

**Action for the executing agent:**
1. `superpowers:writing-plans` → `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-05-paddle-webhook-handlers.md`. The per-task plan **must** break this into one sub-task per handler, plus one for the dedup table/store. Don't try to land all 5 in one commit.
2. `superpowers:subagent-driven-development`.
3. Sign-off + acceptance.

- [ ] Task 5 complete

---

## Task 6: `@paddle/paddle-js` integration in `~/autumn-demo/frontend`

**Why sixth:** The autumn demo currently expects a `paymentUrl` to redirect to (Stripe Checkout style). Paddle's hosted checkout is overlay-only (`Paddle.Checkout.open(...)`), driven by Paddle.js in the browser.

**Scope:**
- Add `@paddle/paddle-js` to `~/autumn-demo/frontend/package.json` and reinstall.
- Initialize Paddle.js with the org's `client_token` (Paddle's public client-side token). This requires either:
  - Adding the client token to the org's `paddle_config` and exposing a sanitized version through `GET /organization` (similar to how Stripe's publishable key flows today), **or**
  - Letting the demo configure it via env directly. Pick during per-task planning.
- Update the demo's "subscribe" flow: when autumn returns `{ paymentUrl, ... }` from `attach`, branch on `org.billing_provider`:
  - Stripe → redirect to `paymentUrl` (existing behavior).
  - Paddle → call `Paddle.Checkout.open({ items: <from autumn>, customer: { email } })` to render the inline overlay. The autumn attach response will need to include the items array + customer email for Paddle in addition to the URL — extend the response type accordingly.
- Handle `checkout.completed` / `checkout.closed` Paddle.js events: on completed, call back into autumn's `attach` confirmation (or just let the webhook handle the state change — confirm during per-task planning).

**Files in scope:**
- `~/autumn-demo/frontend/package.json` — add `@paddle/paddle-js`
- `~/autumn-demo/frontend/src/...` — wherever the current attach/subscribe button lives
- `server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts` (already touched in Task 4) — may need to extend the Paddle branch to include `items[]` and `paddleCustomer.email` in the response
- `shared/api/billing/attach/...` — extend the response schema
- Optionally: extend `vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx` to capture/display the `client_token` if Task 6's planner picks the "store on org" path.

**Acceptance:**
- In the demo, clicking "Subscribe" on a Paddle-backed plan opens the Paddle.js overlay (sandbox).
- Completing the sandbox checkout closes the overlay; the demo's customer view reflects the new active product after the webhook lands (Task 5).

**Action for the executing agent:**
1. `superpowers:writing-plans` → `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-06-paddle-js-demo-integration.md`.
2. `superpowers:subagent-driven-development`. Note that this task touches both this repo and `~/autumn-demo/` — be deliberate about which commits land where.
3. Sign-off + acceptance.

- [ ] Task 6 complete

---

## Task 7: End-to-end smoke test against Paddle sandbox

**Why last:** All earlier tasks need to be in place before this becomes meaningful. This task locks in that the system stays working.

**Scope:**
- Write a manual runbook (`docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md`) that walks through:
  1. Configuring Paddle sandbox keys via the dashboard UI.
  2. Creating a plan in autumn with a paid item mapped to a sandbox Paddle price ID.
  3. Triggering attach from the demo, completing the overlay checkout with a Paddle test card.
  4. Verifying webhook delivery (look at server logs for `Paddle webhook received: subscription.created`).
  5. Confirming the autumn `customer_products` row is `active` with the right `processor.id`, and an autumn `invoices` row exists with `processor_type: 'paddle'`.
- Encode the deterministic parts as an automated integration test (`server/tests/scenarios/paddle/e2e/full-flow.test.ts`) that uses the fixture-payload pattern: drive attach via the public API, then post fixture webhook bodies (signed with the local webhook secret), then assert the resulting DB state.

**Files in scope:**
- `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-runbook.md`
- `server/tests/scenarios/paddle/e2e/full-flow.test.ts`
- Reuse fixtures created in Task 5

**Acceptance:**
- Manual runbook executed by a human → real Paddle sandbox checkout → correct DB state.
- Automated integration test green in CI (or under local `bun test`).

**Action for the executing agent:**
1. `superpowers:writing-plans` → `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/task-07-e2e-smoke.md`.
2. `superpowers:subagent-driven-development`.
3. Sign-off + acceptance.

- [ ] Task 7 complete

---

## Cross-task standards

- **Branching/commits.** All work lands on `nikrabaev/paddle-support-rebased`. Each task ends with at least one commit (multi-commit tasks are fine and encouraged for Task 5). Pre-commit hook (`bun ts` in `server/`) currently fails locally because of unrelated drift in the rebased branch — do not skip the hook to land your own commits; investigate and fix or coordinate before deciding to use `--no-verify`.
- **Type-safety.** Every task touching server code must end with `bun ts` clean **for the files touched in that task** (the global typecheck has 1500+ pre-existing errors from rebase drift in test/helper code; do not let new errors accumulate in the files you modify).
- **Testing.** TDD throughout — write the failing test first, then the implementation. Integration tests over unit tests for anything that crosses the SDK or DB.
- **DB migrations.** If any task generates a new drizzle migration, it must use the same idempotent-apply pattern we used for `0001_rare_james_howlett` (see `server/_apply_migration.ts` history in chat — no longer in tree but the pattern: enable required extensions first, swallow `42P07`/`42701`/`42710`/`42703-on-rename` codes for re-runs).
- **Sandbox safety.** Every operation must be safe to run repeatedly against a Paddle sandbox account. Never call Paddle production endpoints from this work.
- **Per-task plan location.** All fine-grained per-task plans go under `docs/superpowers/plans/2026-05-10-paddle-purchase-flow/`. Do not nest deeper.

---

## Self-review

- **Spec coverage:** Every gap in the audit (sections 1–7 of "What's missing") is mapped to exactly one of Tasks 1–7. ✓
- **Placeholder scan:** No "TBD", "fill in details", or generic "add error handling" prose; concrete files and acceptance criteria everywhere. ✓
- **Type/name consistency:** The `paddle_price_id` field, the `customer_products.processor.id` field, the `paymentUrl` response key, and the `EventNotification` SDK type are referenced consistently across tasks. ✓
- **Ordering:** Dependencies flow forward only — Task N never depends on Task >N. Tasks 1, 2, 3 can be parallelized once their per-task plans exist; Tasks 4, 5, 6, 7 are strictly sequential. ✓

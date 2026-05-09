# PRD: Provider Abstraction Layer + Paddle Integration

## Context

Autumn's billing system is deeply coupled to Stripe across ~230+ files (78 in V2 providers, 152 in external/stripe). The V2 billing pipeline is already ~40-50% provider-agnostic — the `AutumnBillingPlan` (compute phase) has zero Stripe involvement — but Setup, Evaluate, and Execute stages all hardcode Stripe. The public API exposes `stripe_id` fields directly to SDK consumers.

**Goal**: Extract a provider abstraction, isolate Stripe behind it, add Paddle as a second provider (multi-provider coexistence per org), rename `stripe_id` → `provider_id` via API versioning, and cover everything with e2e tests.

**Constraints**: Greenfield only (no migration tooling). Paddle lacks subscription schedules, test clocks, billing meters, and Connect — all need workarounds.

---

## Phase 1: Provider Abstraction Layer (Foundation)

Zero behavioral changes. Stripe works identically but routed through a new abstraction.

### 1.1 Define provider interface & types

**Create** `shared/models/billingModels/provider/providerInterface.ts`:
```typescript
interface BillingProvider {
  type: ProcessorType;
  setupBillingContext(params: ProviderSetupParams): Promise<ProviderBillingContext>;
  evaluateBillingPlan(params: ProviderEvaluateParams): Promise<ProviderBillingPlan>;
  executeBillingPlan(params: ProviderExecuteParams): Promise<ProviderBillingPlanResult>;
}
```

**Create** `shared/models/billingModels/provider/providerTypes.ts`:
- `ProviderBillingPlan` — base with `_providerType: ProcessorType`
- `ProviderBillingPlanResult` — base with `providerInvoiceId?`, `providerSubscriptionId?`, `deferred?`, `requiredAction?`
- `ProviderBillingContext` — base with `_providerType`, `testClockFrozenTime?`

### 1.2 Generify core types (additive only, no removals)

**Modify** `shared/models/billingModels/plan/billingPlan.ts`:
- Change `{ autumn, stripe }` → `{ autumn, provider?: ProviderBillingPlan, stripe?: StripeBillingPlan, paddle?: PaddleBillingPlan }`

**Modify** `shared/models/billingModels/plan/billingResult.ts`:
- Add `provider?: ProviderBillingPlanResult` alongside existing `stripe` field

**Modify** `shared/models/billingModels/context/billingContext.ts`:
- Add `providerContext?: ProviderBillingContext` field. Keep all `stripeCustomer`, `stripeSubscription`, etc. as-is.

**Modify** `shared/models/billingModels/context/attachBillingContext.ts`:
- Add `"paddle_checkout"` to `CheckoutModeSchema`

**Modify** `shared/models/genModels/genEnums.ts`:
- Add `Paddle = "paddle"` to `ProcessorType`

### 1.3 Provider registry + Stripe wrapper

**Create** `server/src/internal/billing/v2/providers/providerRegistry.ts`:
- `Map<ProcessorType, BillingProvider>` with `registerProvider()`, `getProvider()`, `getOrgProvider(org): ProcessorType`

**Create** `server/src/internal/billing/v2/providers/stripe/stripeBillingProvider.ts`:
- Implements `BillingProvider` by delegating to existing `setupStripeBillingContext`, `evaluateStripeBillingPlan`, `executeStripeBillingPlan`

### 1.4 Route action entry points through registry

**Modify** these files to replace direct Stripe imports with `getProvider(orgProvider).method(...)`:
- `server/src/internal/billing/v2/actions/attach/attach.ts`
- `server/src/internal/billing/v2/actions/attach/setup/setupAttachBillingContext.ts`
- `server/src/internal/billing/v2/actions/multiAttach/` (same pattern)
- `server/src/internal/billing/v2/actions/updateSubscription/` (same pattern)
- `server/src/internal/billing/v2/actions/setupPayment/setupPayment.ts`
- `server/src/internal/billing/v2/execute/executeBillingPlan.ts` — replace direct `executeStripeBillingPlan` call

### Verification
All 739 existing tests pass unchanged. Stripe path is functionally identical.

---

## Phase 2: Database & API Generification

### 2.1 DB schema changes (additive, no renames)

Add columns via Drizzle migration:

| Table | New Columns |
|-------|------------|
| `subscriptions` | `provider_id text`, `provider_schedule_id text`, `provider_type text default 'stripe'` |
| `invoices` | `provider_id text`, `provider_type text` |
| `invoice_line_items` | `provider_id text`, `provider_invoice_id text` |
| `checkouts` | `provider_invoice_id text`, `provider_type text` |
| `organizations` | `paddle_config jsonb`, `paddle_connected boolean default false`, `billing_provider text default 'stripe'` |

Backfill: `UPDATE subscriptions SET provider_id = stripe_id WHERE stripe_id IS NOT NULL` (etc.)

Add `paddle_price_id` to price config models:
- `shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts`
- `shared/models/productModels/priceModels/priceConfig/usagePriceConfig.ts`

### 2.2 API version change (`stripe_id` → `provider_id`)

**Modify** `shared/api/customers/baseApiCustomer.ts` — add `provider_id` field
**Modify** `shared/api/others/apiInvoice/apiInvoiceV1.ts` — add `provider_id` field
**Modify** `shared/api/billing/common/billingResponse.ts` — add `provider_id` on invoice
**Modify** `shared/api/common/customerData.ts` — add `provider_id` input

**Create** version change files to transform `provider_id` ↔ `stripe_id` for backwards compat.

### 2.3 Paddle org config

**Modify** `shared/models/genModels/processorSchemas.ts`:
- Add `PaddleProcessorConfigSchema` with `api_key`, `sandbox_api_key`, `webhook_secret`, `sandbox_webhook_secret`

---

## Phase 3: Paddle Provider Implementation

The largest phase. Mirror Stripe's directory structure.

### 3.1 Paddle SDK layer (`server/src/external/paddle/`)

```
external/paddle/
├── paddleClient.ts              — Factory: new Paddle(apiKey, { environment })
├── customers/
│   └── operations/              — createPaddleCustomer, getPaddleCustomer, updatePaddleCustomer
├── subscriptions/
│   └── operations/              — create, update, cancel, pause, resume, get, previewUpdate
├── transactions/
│   └── operations/              — create, get, preview, invoice
├── discounts/
│   └── operations/              — create, get, list
├── prices/
│   └── operations/              — create, get
├── products/
│   └── operations/              — create, get
├── webhookHandlers/
│   ├── handlePaddleSubscriptionCreated.ts
│   ├── handlePaddleSubscriptionUpdated.ts
│   ├── handlePaddleSubscriptionCanceled.ts
│   ├── handlePaddleTransactionCompleted.ts
│   └── handlePaddleTransactionPaid.ts
└── paddleWebhookRouter.ts       — Hono router for /webhooks/paddle
```

### 3.2 Paddle billing provider (`server/src/internal/billing/v2/providers/paddle/`)

```
providers/paddle/
├── paddleBillingProvider.ts     — Implements BillingProvider
├── setup/
│   ├── setupPaddleBillingContext.ts
│   ├── fetchPaddleCustomerForBilling.ts
│   └── fetchPaddleSubscriptionForBilling.ts
├── actionBuilders/
│   ├── evaluatePaddleBillingPlan.ts
│   ├── buildPaddleSubscriptionAction.ts
│   ├── buildPaddleTransactionAction.ts
│   └── buildPaddleCheckoutAction.ts
├── execute/
│   ├── executePaddleBillingPlan.ts
│   ├── executePaddleSubscriptionAction.ts
│   ├── executePaddleTransactionAction.ts
│   └── executePaddleCheckoutAction.ts
├── utils/
│   ├── paddleItemSpec/
│   ├── discounts/
│   └── subscriptions/
└── logs/
```

### 3.3 Paddle type definitions (`shared/models/billingModels/paddle/`)

- `PaddleBillingPlan` extending `ProviderBillingPlan` — `subscriptionAction`, `transactionAction`, `checkoutAction`
- `PaddleBillingContext` extending `ProviderBillingContext` — `paddleCustomer`, `paddleSubscription`, `paddleDiscount`
- `PaddleBillingPlanResult` extending `ProviderBillingPlanResult`

### 3.4 Feature mapping (Stripe → Paddle)

| Stripe Concept | Paddle Equivalent |
|---------------|-------------------|
| Checkout Session | Transaction with `checkout.url` |
| Subscription create/update/cancel | `subscriptions.create/update/cancel` |
| Invoice | Transaction (Paddle's transaction ≈ invoice) |
| Invoice items | `subscriptions.createCharge()` for one-time charges |
| Coupon / Promotion Code | Discount entity |
| Billing Portal | `customerPortalSessions.create()` |
| Products & Prices | Products & Prices (direct mapping) |
| Payment Methods | Managed by Paddle (no explicit PM API) |
| Proration | `prorationBillingMode` param on subscription update |

---

## Phase 4: Paddle Feature Gap Workarounds

### 4.1 Autumn-managed subscription scheduling (replaces Stripe Subscription Schedules)

**Create** `shared/models/schedulingModels/scheduledChangeTable.ts`:
- New table `scheduled_subscription_changes`: `id`, `subscription_id`, `org_id`, `env`, `execute_at`, `action` (jsonb), `status` (pending/executed/canceled), `created_at`

**Create** `server/src/internal/billing/v2/providers/paddle/scheduling/`:
- `autumnScheduler.ts` — insert/cancel scheduled changes
- `executeScheduledChange.ts` — execute a due change via billing pipeline
- Hatchet workflow `triggerScheduledSubscriptionChange` — polls table, executes due entries

Paddle's `evaluatePaddleBillingPlan` will produce `scheduleAction` entries writing to this table instead of calling a provider API.

### 4.2 Usage billing without billing meters

Autumn already tracks usage via entitlement balances. For Paddle orgs:
- At billing time, compute usage charges from Autumn's balance data
- Apply via `paddle.subscriptions.createCharge()` or transaction line items
- No new infrastructure — just implementation in Paddle action builders

### 4.3 Test clock workaround

**Create** `server/tests/utils/paddleTestUtils.ts`:
- `createPaddleTestOrg()` — org with Paddle sandbox config
- `advancePaddleTestTime(ctx, ms)` — override `currentEpochMs` in billing context
- `waitForPaddleWebhook(eventType, timeout)` — poll for webhook delivery
- `simulatePaddleRenewal(subscriptionId)` — manual charge for renewal simulation

Strategy: Unit tests mock Paddle SDK. Integration tests use Paddle sandbox with short billing intervals. Time-dependent tests use `currentEpochMs` override.

### 4.4 Multi-tenant without Connect

Each tenant org stores its own Paddle API key in `paddle_config`. The existing org hierarchy handles relationships. `getOrgProvider()` reads from the org's own config. No new infrastructure needed.

---

## Phase 5: Org-Level Provider Selection & Frontend

### 5.1 Provider selection logic

**Modify** `providerRegistry.ts`:
- `getOrgProvider(org)` reads `org.billing_provider` field

### 5.2 Paddle configuration API

**Create** `server/src/internal/orgs/handlers/paddleHandlers/`:
- `handlePaddleApiKeySetup.ts` — validate key against Paddle API, store encrypted in `paddle_config`
- `handleGetPaddleConfig.ts` — return sanitized config

### 5.3 Frontend changes

**Create**:
- `vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx`
- `vite/src/views/onboarding2/ConnectPaddleDialog.tsx`
- `vite/src/hooks/queries/usePaddleConfigQuery.tsx`

**Modify**:
- Onboarding flow — offer Stripe/Paddle choice
- Developer settings — show provider-specific config panel
- `vite/src/utils/linkUtils.ts` — add Paddle dashboard link helpers

---

## Phase 6: End-to-End Tests

### 6.1 Test infrastructure updates

**Modify** `server/tests/utils/testInitUtils/initScenario.ts`:
- Add `s.provider(type)` method to scenario builder
- When `provider=paddle`, use Paddle org setup and test utils

**Modify** `server/tests/utils/testInitUtils/createTestContext.ts`:
- Support Paddle test contexts (no `stripeCli`, has `paddleCli` instead)

### 6.2 Paddle test scenarios

**Create** `server/tests/scenarios/paddle/`:
- `attach/basic-attach.test.ts` — simple product attachment
- `attach/upgrade-downgrade.test.ts` — plan changes with proration
- `checkout/paddle-checkout.test.ts` — checkout URL flow
- `cancel/cancel-resubscribe.test.ts` — subscription lifecycle
- `usage/usage-billing.test.ts` — usage-based charging
- `scheduling/autumn-schedule.test.ts` — scheduled future changes
- `discounts/paddle-discount.test.ts` — coupon/discount application

### 6.3 Provider-agnostic assertions

**Create** `server/tests/utils/expectUtils/expectProviderCorrect.ts`:
- Assertions that validate billing results regardless of provider
- Delegates to provider-specific assertions when narrowing needed

---

## Phase 7: Cleanup & Hardening

- Audit `server/src/internal/billing/v2/setup/` for leaked Stripe imports (e.g. `setupBillingCycleAnchor.ts` imports `Stripe` directly)
- Converge `orgToReturnUrl` to read from active provider's config, not just `stripe_config`
- Remove Stripe-specific assumptions from generic billing utilities in `shared/utils/`
- Add provider field to OpenTelemetry traces for observability

---

## Execution Order & Dependencies

```
Phase 1 (Foundation) ──┬──> Phase 2 (DB/API)     ──> Phase 5 (Org Selection + Frontend)
                       │                                        │
                       └──> Phase 3 (Paddle Impl) ──> Phase 4 (Gap Workarounds)
                                                                │
                                                                v
                                                         Phase 6 (Tests)
                                                                │
                                                                v
                                                         Phase 7 (Cleanup)
```

Phases 2 and 3 can proceed in parallel after Phase 1.

## Key Risk Mitigations

1. **BillingContext generification** (Phase 1.4) — additive only, no field removals. Stripe fields become "populated when provider=stripe".
2. **Subscription scheduling** (Phase 4.1) — use DB transactions + idempotency keys to prevent double-execution or missed execution.
3. **Test determinism without test clocks** (Phase 4.3) — generous timeouts, `currentEpochMs` override for time-sensitive logic, daily billing intervals in sandbox.


Output <promise>COMPLETE</promise> when done.
# Modular Payment Providers — Meta-Plan

**Status:** Meta-plan (decomposes the work into seven sub-projects, each of which gets its own brainstorm → spec → plan → PR cycle).

**Date:** 2026-05-10

**Anchor branch:** `nikrabaev/modular-payment-providers` — used as the planning/meta home only. Each sub-project gets its own branch off `dev`.

---

## Goal

Make payment providers (currently Stripe and Paddle, hardcoded across ~400 files) **completely modular**. After this work, adding a new provider — Lemon Squeezy, Chargebee, or a fork's custom provider — is "create a folder under `server/src/internal/billing/v2/providers/<name>/` and call `registerProvider(...)`." No edits to shared enums, no edits to schemas, no edits to other providers, no edits to the registry itself.

## Audience for the modularity

**Self-hostable / fork-friendly.** A fork drops in its own provider implementation in-repo without touching core code. We do **not** ship a public `@autumn/provider-sdk` npm package; third-party providers are out of scope.

## What's in scope

The audit (2026-05-10) found Stripe/Paddle hardcoded across these subsystems. This meta-plan covers all of them:

- Type/schema layer (`ProcessorType` enum, `org.stripe_connected` / `org.paddle_connected` / `org.stripe_config` / `org.paddle_config` columns, hardcoded `"stripe" | "paddle"` literals).
- The expanded `BillingProvider` interface (today it has only `evaluateBillingPlan` + `executeBillingPlan` — stub-like).
- All V2 action builders / executors.
- Backend call sites that currently import `stripeCli` / `paddleClient` directly (~360 / ~37 files).
- Webhook routing (15+ Stripe handlers + 10+ Paddle handlers, dispatched by per-provider routers).
- Frontend (`BillingProviderSelector`, `ConfigureStripe`, `ConfigurePaddle`, `DevView` tab routing, capability-gated UI).
- Sync worker (`packages/stripe-sync` becomes a generic engine).

## What's out of scope

1. Public plugin SDK / npm package. No `@autumn/provider-sdk` published.
2. Legacy V1 billing flow (`server/src/internal/billing/attach/`). It is dead — anything that breaks gets deleted, not migrated.
3. Public Autumn API contract changes. SDK consumers (`packages/autumn-js`, `packages/atmn`, OpenAPI clients) should not see breaking shape changes from this work.
4. RevenueCat / Vercel as full `BillingProvider`s. They stay as plain `processor_configs` entries; sub-project #7 may rip them out, but they are not promoted to the new interface.
5. Multi-provider-per-org. An org still has one active billing provider at a time (`org.billing_provider`); connecting Stripe and Paddle simultaneously remains a configuration concern, not a routing one.
6. Provider-level migration tooling. Helping a fork move customers from one provider to another is not part of this work.
7. New billing features. No new flows (no metering, dunning, tax). Behavior parity with today is the bar.
8. Performance / cache work. We accept the function-call indirection introduced by the interface.

## Cross-cutting principles

These rules apply to every sub-project; they are the test for "is the system actually modular?"

1. **The provider registry is the single source of truth for "what providers exist."** Anywhere code wants to know which providers are valid, it asks the registry. No hardcoded `["stripe", "paddle"]` arrays. No `if (type === "stripe")` branches outside `providers/stripe/`.
2. **Provider implementations are self-contained.** A provider folder owns its SDK wrapper, action builders, webhook handlers, config schema, capability declaration, and (optional) sync hook. Adding a fork provider is "create folder + call `registerProvider`" — no edits to shared types, no edits to other providers, no edits to the registry itself.
3. **No SDK types leak across the boundary.** `Stripe.Checkout.Session`, `Paddle.Transaction`, etc. exist only inside their provider folders. The interface speaks in Autumn-owned shapes — `ProviderCustomer`, `ProviderCheckoutSession`, `ProviderInvoice`, `ProviderEvent`.
4. **Capability flags drive both backend and frontend.** Each provider declares `capabilities: { checkout, portal, refunds, sync, ... }`. Routes check capabilities before dispatching; UI hides buttons whose capability is `false`. A missing capability raises a typed `NotSupported` failure, not a runtime crash.
5. **V2 is the only first-class flow.** V1 paths that break in this work are deleted. The public API stays stable; everything internal is fair game.

## Sub-projects

Each sub-project gets its own brainstorm session, its own spec under `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`, its own implementation plan under `docs/superpowers/plans/`, and its own PR.

### Sub-project #1 — Foundation (types + org connections schema)

**Delivers**

- `ProcessorType` becomes registry-derived (open string); the closed enum disappears or shrinks to a recognized-defaults set.
- `org.stripe_connected` / `org.stripe_config` / `org.paddle_connected` / `org.paddle_config` are replaced by a generic `org.connections: Record<ProviderType, ConnectionConfig>` (or by extending the existing `processor_configs` JSONB — that decision is made in the sub-project's own brainstorm).
- Drizzle migration with backfill for existing rows.
- `getOrgProviderType`, `handleSetBillingProvider`, and the frontend `BillingProviderSelector` stop hardcoding `"stripe" | "paddle"` and instead drive off the registry.
- V1 code that breaks: deleted.

**Acceptance criteria**

- `grep -rE "stripe_connected|paddle_connected|stripe_config|paddle_config" server/src/ vite/src/ shared/` returns no matches (except the migration file itself).
- A new (test-only) provider can be registered and the selector renders it.

**Why first:** every later sub-project reads org connection state. Refactoring the schema after the interface lands would force a second pass.

### Sub-project #2 — Expanded `BillingProvider` interface + Stripe/Paddle reimplementations

**Delivers**

- The full `BillingProvider` contract: `type`, `capabilities`, `createCustomer`, `lookupCustomer`, `createCheckout`, `createPortalSession`, `refund`, `mapInvoiceToAutumn`, `parseWebhookEvent`, `dispatchEvent`, payment-method ops, sync hooks.
- Standardized return types: `ProviderCustomer`, `ProviderCheckoutSession`, `ProviderInvoice`, `ProviderEvent` — none of which expose `Stripe.*` or `Paddle.*` types.
- A `ProviderCapabilities` shape.
- Stripe and Paddle providers fully implement the new interface, internally wrapping their existing `external/` SDK code.
- Existing direct call sites still bypass the interface (migrated in sub-project #3).

**Acceptance criteria**

- The interface is comprehensive enough that sub-project #3 has somewhere to dispatch every existing call site.
- Stripe and Paddle reference implementations expose every method they support and declare every other method as unsupported via capabilities.

**Why second:** the contract has to exist before consumers can migrate. Stripe and Paddle act as two reference implementations that prove the interface is complete.

### Sub-project #3 — Migrate backend call sites to the interface

**Delivers**

- Every consumer of Stripe/Paddle SDKs in `server/src/` (customers, products, invoices, checkout, billing portal, refunds, payment methods) routes through `getProvider({ type }).method(...)`.
- `CusService.getByStripeId` becomes `CusService.getByProviderId({ type, externalId })`. Hardcoded `processor.id` and `processor === "stripe"` lookups become provider-agnostic.
- After this lands, `external/stripe/` and `external/paddle/` are imported only from inside `providers/stripe/` and `providers/paddle/`.

**Acceptance criteria**

- `grep -rE "from .external/stripe|from .external/paddle" server/src` returns matches only under `providers/stripe/` and `providers/paddle/`.
- The behavior of every existing customer-facing flow is unchanged.

**Note:** the sub-project's own brainstorm decides whether to land as one large PR or split into 3a/3b/3c by surface (customer + portal, checkout + invoices, refunds + payment methods).

### Sub-project #4 — Webhook router

**Delivers**

- A single `/v1/webhooks/:provider` route that calls `provider.parseWebhookEvent(rawBody, headers)` and then `provider.dispatchEvent(event)`.
- The 15+ Stripe webhook handlers and 10+ Paddle webhook handlers move *inside* their provider folders.
- Adding a fork's webhook is "implement those two methods on your provider" — no router edit.

**Acceptance criteria**

- The router contains zero provider-specific logic.
- Existing Stripe and Paddle webhook events still process end-to-end with byte-identical side effects.

### Sub-project #5 — Frontend modularization

**Delivers**

- `ConfigureStripe.tsx` + `ConfigurePaddle.tsx` collapse into one `ConfigureProvider.tsx` driven by a `configSchema` exported from each provider.
- `BillingProviderSelector` and `DevView` tab routing become registry-driven.
- All `org.stripe_connected` / `org.paddle_connected` reads become `org.connections[type]?.connected`.
- UI buttons (Manage subscription, Refund, …) gated by `provider.capabilities`.

**Acceptance criteria**

- Adding a fork provider's config UI requires only declaring its `configSchema` in the provider folder.
- `grep -rE '"stripe"|"paddle"' vite/src/` returns matches only under a per-provider UI folder (if one exists for provider-specific React, e.g. card-collection widgets) — never inside generic views, hooks, or selectors.

**Soft dependency:** depends on #1 (registry/schema) and #2 (capabilities). Can ship before #3 and #4 land — capability-gated buttons may briefly hit half-migrated routes, which is manageable.

### Sub-project #6 — Generic sync engine

**Delivers**

- `packages/stripe-sync` becomes provider-agnostic (likely renamed `packages/event-sync` or moved into `server/`; the sub-project decides).
- The engine asks the provider for: subscribed events, event → table mapping, history pagination.
- Stripe is the first user. Providers with `capabilities.sync = false` (e.g., Paddle today) are silently skipped.

**Acceptance criteria**

- The sync engine contains zero `Stripe.*` types or `import "stripe"` statements.
- A sync-supporting fork provider can plug in by implementing the relevant interface methods.

### Sub-project #7 — Cleanup + fork-friendliness pass

**Delivers**

- CI guard: literal `"stripe"` / `"paddle"` strings forbidden outside `providers/{stripe,paddle}/`, schema migrations, and tests.
- CI guard: `external/stripe` / `external/paddle` imported only from the matching provider folder.
- `docs/adding-a-provider.md` walking through end-to-end provider registration.
- Decide RevenueCat / Vercel `ProcessorType` fate: keep as config-only entries or rip out.

**Acceptance criteria**

- CI guards pass.
- A new contributor can follow `docs/adding-a-provider.md` end-to-end without reading core code.

## Ordering and dependencies

```
Phase 1   ┌──────────────────────────────────────────────────┐
          │ #1  Foundation (types + org connections schema)  │
          └──────────────────────────────────────────────────┘
                              │
Phase 2   ┌──────────────────────────────────────────────────┐
          │ #2  Expanded interface + Stripe/Paddle impls     │
          └──────────────────────────────────────────────────┘
                              │
Phase 3   ┌──────────────┬──────────────┬───────────────────┐
          │ #3 Backend   │ #4 Webhook   │ #5 Frontend       │
          │ call sites   │ router       │ modularization    │
          └──────────────┴──────────────┴───────────────────┘
                              │
Phase 4   ┌──────────────────────────────────────────────────┐
          │ #6  Generic sync engine                          │
          └──────────────────────────────────────────────────┘
                              │
Phase 5   ┌──────────────────────────────────────────────────┐
          │ #7  Cleanup + fork-friendliness CI guards + docs │
          └──────────────────────────────────────────────────┘
```

**Hard dependencies:**

- #2 depends on #1 (interface methods accept `ConnectionConfig`).
- #3, #4, #5 each depend on #2 (they consume the interface).
- #5 also depends on #1 (registry-driven UI reads the connections schema).
- #7 depends on every other sub-project (CI guards would fail otherwise).

**Soft dependencies (re-orderable):**

- **#6 (sync) only depends on #2.** Placed after Phase 3 because shipping it earlier means the sync worker briefly imports both old `external/stripe` utilities and the new generic engine — extra churn. If sync work becomes urgent, it can move into Phase 3.
- **#5 (frontend) only depends on #1 + #2.** Could ship before #3/#4 land. The risk: while Stripe/Paddle backend code still has direct SDK calls, the frontend's capability-gated UI may show buttons that hit half-migrated routes. Manageable but noisy.

**Parallelism in Phase 3:** the three sub-projects touch disjoint code (call sites vs. webhook router vs. frontend) and can be three branches/PRs in flight at once.

## Branch strategy

- Keep `nikrabaev/modular-payment-providers` as the meta-plan home only — this document lives here.
- Every sub-project gets its own branch off `dev`, its own spec under `docs/superpowers/specs/`, its own plan under `docs/superpowers/plans/`, and its own PR.
- We do **not** want a single 7-sub-project mega-branch.

## Decisions deferred to each sub-project's own brainstorm

Each sub-project will need to nail down details that this meta-plan intentionally leaves open:

- **#1:** Whether to extend the existing `processor_configs` JSONB or add a new `connections` column. Whether `ProcessorType` becomes a branded string or plain `string`. One-shot SQL migration vs. drizzle migration with backfill.
- **#2:** Exact method list and signatures of `BillingProvider`. What goes in `capabilities` vs. what's a method-level concern.
- **#3:** Whether to split into 3a/3b/3c by surface or land as one large PR.
- **#4:** Webhook idempotency / replay semantics (router or provider owns dedup).
- **#5:** Whether the per-provider `configSchema` is a zod schema, JSON-Schema, or a custom DSL.
- **#6:** Whether the generic engine lives in `packages/event-sync` or moves into `server/`.
- **#7:** RevenueCat / Vercel — config-only stay or rip out.

## Definition of done (for the whole effort)

The work is complete when **all** of the following hold:

1. `grep -rE '"stripe"|"paddle"'` under `server/src/`, `vite/src/`, and `shared/` returns matches only inside `providers/{stripe,paddle}/`, schema migrations, and tests.
2. `grep -rE "from .external/stripe|from .external/paddle"` returns matches only inside the corresponding provider folder.
3. The `BillingProvider` interface covers every consumer-visible flow that today calls `stripeCli` or `paddleClient` directly.
4. The frontend renders provider config UI, the selector, and capability-gated buttons entirely from the provider registry.
5. The sync engine is provider-agnostic; Stripe is one user of it.
6. CI guards in #7 are wired and passing.
7. `docs/adding-a-provider.md` walks a fork through registering a brand-new provider end-to-end without editing core code.

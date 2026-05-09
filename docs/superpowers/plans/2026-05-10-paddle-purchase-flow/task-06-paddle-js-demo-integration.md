# Task 6 — `@paddle/paddle-js` integration in `~/autumn-demo/frontend`

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** End-to-end purchase from the autumn-demo: clicking "Subscribe" on a Paddle-backed plan opens the Paddle.js inline overlay (sandbox), the buyer pays with a sandbox card, the overlay closes, and the demo customer view reflects the new active product after the webhook lands (Task 5).

**Architecture:**
- The autumn server's `attach` response is extended with a `paddle_checkout` field that carries `transaction_id`, `items`, and `customer.email`. `payment_url` continues to carry the Paddle hosted-checkout URL as a fallback.
- Per-org Paddle public credentials (`paddle_client_token`, `sandbox_paddle_client_token`) are stored on `organizations.paddle_config` and exposed (sanitized — only the public token + env, never the secret api_key/webhook_secret) via the existing `GET /organization` endpoint.
- The autumn `vite/` dashboard's `ConfigurePaddle` panel captures the client token alongside the API key and webhook secret.
- Because the published `autumn-js` SDK uses a closed Zod schema (`AttachResponse$inboundSchema`) that **strips unknown fields**, the demo cannot read `paddle_checkout` via `customer.attach()` from `autumn-js/react`. Instead, the demo's own backend exposes:
  - `GET /api/billing-config` → proxies the sanitized public org info from `GET /v1/organization`.
  - `POST /api/attach` → calls autumn's `POST /v1/attach` directly via `fetch` with the secret key, returning the **raw** response (including `paddle_checkout`) to the browser.
- The demo frontend reads `billing_provider`. Stripe → existing `customer.attach()` + redirect to `paymentUrl`. Paddle → call `POST /api/attach`, then `paddle.Checkout.open({ transactionId })`. We rely on autumn's webhook (Task 5) for source-of-truth subscription state — `successCallback` only triggers an optimistic `customer.refetch()`.

**Tech Stack:**
- Demo frontend: React 19 + Vite 8 + `@paddle/paddle-js@^1.6.4` (latest stable, JavaScript not TypeScript, npm — `package-lock.json` present, no `bun.lockb`).
- Demo backend: Express + `autumn-js` + raw `fetch` for the new `/api/attach` proxy.
- Autumn server: Bun, Hono, Drizzle, Zod v4 (`zod/v4`).
- Autumn `vite/` dashboard: React + Vite, v2 components, `bun:test` for unit tests.

**Working directories** (every command makes this explicit):
- `[autumn]` = `/Users/nikrabaev/Work/personal/autumn` — branch `nikrabaev/paddle-support-rebased`.
- `[demo-fe]` = `/Users/nikrabaev/autumn-demo/frontend` — separate npm-managed repo.
- `[demo-be]` = `/Users/nikrabaev/autumn-demo/backend` — separate npm-managed repo (commits land separately from the autumn repo).

**Decisions locked (do not re-discuss during execution):**
1. **Client token storage:** stored on the org (`paddle_config.paddle_client_token` + `paddle_config.sandbox_paddle_client_token`). Why preferred over an env-only path: avoids tying a public token to a server deployment, makes the sandbox/live switch a per-org config, and matches how Stripe's publishable key flows today (per-org, exposed publicly).
2. **Sanitization:** `GET /organization` exposes only the *public* paddle bits — `paddle_client_token`, `sandbox_paddle_client_token`, and a derived `env` (`"sandbox"` or `"production"`). The `api_key`, `sandbox_api_key`, `webhook_secret`, and `sandbox_webhook_secret` are **never** included in any frontend response.
3. **Attach response shape (extension to `BillingResponse`):**
    ```jsonc
    {
      "customer_id": "...",
      "payment_url": "https://sandbox-checkout.paddle.com/...",  // fallback redirect
      "paddle_checkout": {                                        // NEW, optional
        "transaction_id": "txn_01...",
        "items": [{ "price_id": "pri_01...", "quantity": 1 }],
        "customer": { "email": "buyer@example.com" }
      }
    }
    ```
    Stripe path is unchanged — `paddle_checkout` is `undefined` for Stripe orgs.
4. **Demo opens via** `paddle.Checkout.open({ transactionId: response.paddle_checkout.transaction_id })`. The `items` form is included in the response as a fallback for Paddle inline checkout customizations later but is not used in v1.
5. **`successCallback` behavior:** show an optimistic toast and call `customer.refetch()`. **Do not** call autumn back to confirm — Task 5's webhook is the source of truth.
6. **`closeCallback`:** clear the busy state on the subscribe button. No toast.
7. **Sandbox vs live:** derived from `org.paddle_config.env` exposed in `GET /organization`. The token init happens once per `(env, token)` pair.
8. **Demo test infra:** the demo currently has no test runner. We **will not** add one in this task (out of scope). Demo-side coverage is manual; the runbook section below codifies it. Server-side and `vite/`-side tests use the project's existing `bun test`.

---

## File Structure

**Autumn repo (`[autumn]`):**
- `server/tests/utils/testInitUtils/initScenario.ts` — extend `s.provider` with optional `paddleConfig` overlay (sub-task 6.0).
- `shared/models/genModels/processorSchemas.ts` — extend `PaddleProcessorConfigSchema` + `UpsertPaddleProcessorConfigSchema` with `paddle_client_token` + `sandbox_paddle_client_token`. Add a derived `PaddlePublicConfig` type for the sanitized response.
- `shared/api/billing/common/billingResponse.ts` — add optional `paddle_checkout: { transaction_id, items[], customer: { email } }` field.
- `shared/models/orgModels/frontendOrg.ts` — extend `processor_configs` with a `paddle: { connected, env, client_token }` block (sanitized).
- `server/src/internal/orgs/handlers/paddleHandlers/handleGetPaddleConfig.ts` — surface `has_client_token` flags.
- `server/src/internal/orgs/handlers/paddleHandlers/handlePaddleApiKeySetup.ts` — accept the new client-token fields, validate as non-empty strings, persist.
- `server/src/internal/orgs/orgUtils.ts` — extend `createOrgResponse()` with the `processor_configs.paddle` block.
- `server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts` — when the billing result has `provider.paddleTransaction`, attach `paddle_checkout` to the response and surface `transaction.checkout?.url` as `payment_url`.
- `vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx` — add a third row for the client token (live + sandbox), capture/round-trip the value.
- `vite/src/hooks/queries/usePaddleConfigQuery.tsx` — extend the response interface with `has_client_token` + `has_sandbox_client_token`.
- New tests:
  - `server/tests/scenarios/paddle/checkout/paddle-checkout-response-shape.test.ts` — asserts `paddle_checkout` is in the attach response with the right shape; Stripe path unchanged.
  - `server/tests/scenarios/paddle/orgs/paddle-public-config.test.ts` — asserts `GET /organization` exposes `client_token` + `env` and never the secrets.
  - `vite/tests/views/developer/configure-paddle/configure-paddle-client-token.test.ts` — asserts the new client-token row renders + round-trips the value.

**Demo repo (`[demo-fe]`, `[demo-be]`):**
- `[demo-be]/server.js` — add `GET /api/billing-config` and `POST /api/attach` (proxy to autumn with secret key, returns raw JSON).
- `[demo-fe]/package.json` — add `@paddle/paddle-js@^1.6.4`.
- `[demo-fe]/src/usePaddle.js` — new hook: lazily `initializePaddle({ environment, token })` once per `(env, token)` pair, return the `Paddle` instance (or null).
- `[demo-fe]/src/useBillingConfig.js` — new hook: fetches `/api/billing-config`.
- `[demo-fe]/src/App.jsx` — branch `handleAttach` on `billingConfig.billingProvider`. Stripe → `customer.attach()` (existing). Paddle → fetch `/api/attach`, open the overlay.

---

## Self-review

(performed at the end — see "Self-review" section near the bottom).

---

# Sub-task 6.0 — Test helper: extend `s.provider` to accept `paddleConfig`

**Repo:** `[autumn]`. TDD: write a tiny test that exercises the new overlay, then ship the helper.

**Why first:** Sub-tasks 6.3 and 6.5 both rely on `s.provider({ type: ProcessorType.Paddle, paddleConfig: {...} })` to seed a per-test Paddle config (api keys, webhook secrets, client tokens) onto the org. Doing this as an explicit first step prevents executing agents from discovering the gap mid-test and inventing ad-hoc workarounds.

**Files:**
- Modify: `server/tests/utils/testInitUtils/initScenario.ts`
- Create: `server/tests/scenarios/paddle/initScenario/provider-paddle-config.test.ts`

- [ ] **Step 1: Locate the `s.provider` builder**

```bash
grep -n "s\\.provider\\|provider:.*setup\\|providerType" /Users/nikrabaev/Work/personal/autumn/server/tests/utils/testInitUtils/initScenario.ts | head -20
```

Expected: shows the builder around line ~328 (per the agent's earlier finding) where `provider` setup currently only sets `providerType`.

- [ ] **Step 2: Write the failing test**

Create `server/tests/scenarios/paddle/initScenario/provider-paddle-config.test.ts`:

```typescript
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("initScenario: s.provider paddleConfig overlay", () => {
	test("paddleConfig is merged onto org.paddle_config (sandbox + live)", async () => {
		const { ctx } = await initScenario({
			customerId: "paddle-config-overlay",
			setup: [
				s.provider({
					type: ProcessorType.Paddle,
					paddleConfig: {
						api_key: "pdl_apikey_live_test",
						sandbox_api_key: "pdl_apikey_sandbox_test",
						webhook_secret: "pdl_ntfset_live_test",
						sandbox_webhook_secret: "pdl_ntfset_sandbox_test",
						paddle_client_token: "test_pubtoken_live",
						sandbox_paddle_client_token: "test_pubtoken_sandbox",
					},
				}),
			],
			actions: [],
		});

		const config = ctx.org.paddle_config as Record<string, string | undefined>;
		expect(config.api_key).toBe("pdl_apikey_live_test");
		expect(config.sandbox_api_key).toBe("pdl_apikey_sandbox_test");
		expect(config.webhook_secret).toBe("pdl_ntfset_live_test");
		expect(config.sandbox_webhook_secret).toBe("pdl_ntfset_sandbox_test");
		expect(config.paddle_client_token).toBe("test_pubtoken_live");
		expect(config.sandbox_paddle_client_token).toBe("test_pubtoken_sandbox");
	});

	test("omitting paddleConfig leaves the seeded org with default config (regression guard)", async () => {
		const { ctx } = await initScenario({
			customerId: "paddle-config-default",
			setup: [s.provider({ type: ProcessorType.Paddle })],
			actions: [],
		});

		// The seeded default may be empty or carry a placeholder — the only
		// invariant is that the call doesn't throw and the org still has the
		// paddle billing provider set.
		expect(ctx.org.paddle_config).toBeDefined();
	});
});
```

Run:

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/initScenario/provider-paddle-config.test.ts
```

Expected: FAIL — `s.provider({ paddleConfig })` does not yet accept a `paddleConfig` field; TypeScript rejects the call.

- [ ] **Step 3: Extend the `s.provider` builder**

Open `server/tests/utils/testInitUtils/initScenario.ts`. Find the `s.provider` builder (~line 328). Add an optional `paddleConfig` field to its arg type. When `paddleConfig` is present, the builder must (after the org row is seeded) update the org's `paddle_config` column via the same path the test runner uses for other org-config seeders (mirror the existing pattern — likely `OrgService.update({ db, orgId, updates: { paddle_config: { ...defaults, ...paddleConfig } } })` and a re-fetch onto `ctx.org`).

The shape of `paddleConfig` should mirror `PaddleProcessorConfigSchema` from `shared/models/genModels/processorSchemas.ts`:

```typescript
type ProviderSetupArgs = {
	type: ProcessorType;
	paddleConfig?: Partial<PaddleProcessorConfig>;
};
```

After the update, refresh `ctx.org` so subsequent setup steps and the test's assertions see the merged config.

- [ ] **Step 4: Re-run the test**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/initScenario/provider-paddle-config.test.ts
```

Expected: both tests PASS.

- [ ] **Step 5: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "initScenario\\.ts|provider-paddle-config" || echo "clean"
```

Expected: `clean`.

- [ ] **Step 6: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add server/tests/utils/testInitUtils/initScenario.ts server/tests/scenarios/paddle/initScenario/provider-paddle-config.test.ts && git commit -m "test(paddle): extend s.provider to accept paddleConfig overlay

Lets per-test setups inject paddle_config (api keys, webhook secrets,
client tokens) onto the seeded org. Used by sub-tasks 6.3 and 6.5
which need different paddle credentials per test.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.1 — Schema: add `paddle_client_token` to `PaddleProcessorConfig`

**Repo:** `[autumn]`. Commits land on `nikrabaev/paddle-support-rebased`.

**Files:**
- Modify: `shared/models/genModels/processorSchemas.ts`

- [ ] **Step 1: Read the current schema to confirm the line numbers**

```bash
cd /Users/nikrabaev/Work/personal/autumn && bun run --cwd shared echo ok 2>/dev/null; sed -n '115,135p' shared/models/genModels/processorSchemas.ts
```
Expected: prints lines 115–135 of `processorSchemas.ts` showing `PaddleProcessorConfigSchema` + `UpsertPaddleProcessorConfigSchema`.

- [ ] **Step 2: Extend `PaddleProcessorConfigSchema` + `UpsertPaddleProcessorConfigSchema`**

Edit `shared/models/genModels/processorSchemas.ts`. Replace the existing `PaddleProcessorConfigSchema` and `UpsertPaddleProcessorConfigSchema` blocks with:

```typescript
/**
 * Organization-level Paddle processor configuration
 */
export const PaddleProcessorConfigSchema = z.object({
	api_key: z.string(),
	sandbox_api_key: z.string().optional(),
	webhook_secret: z.string(),
	sandbox_webhook_secret: z.string().optional(),
	success_url: z.string().optional(),
	sandbox_success_url: z.string().optional(),
	// Public client-side token for @paddle/paddle-js (live)
	paddle_client_token: z.string().optional(),
	// Public client-side token for @paddle/paddle-js (sandbox)
	sandbox_paddle_client_token: z.string().optional(),
});

export const UpsertPaddleProcessorConfigSchema = z.object({
	api_key: z.string().min(8).optional(),
	sandbox_api_key: z.string().min(8).optional(),
	webhook_secret: z.string().min(8).optional(),
	sandbox_webhook_secret: z.string().min(8).optional(),
	paddle_client_token: z.string().min(8).optional(),
	sandbox_paddle_client_token: z.string().min(8).optional(),
});
```

- [ ] **Step 3: Add a sanitized `PaddlePublicConfigSchema` for the public org endpoint**

Append to the same file, immediately after `UpsertPaddleProcessorConfigSchema`:

```typescript
/**
 * Sanitized Paddle config exposed via GET /organization.
 * Contains ONLY the public client token + env. Never the api_key or webhook_secret.
 */
export const PaddlePublicConfigSchema = z.object({
	connected: z.boolean(),
	env: z.enum(["sandbox", "production"]),
	client_token: z.string().nullable(),
});

export type PaddlePublicConfig = z.infer<typeof PaddlePublicConfigSchema>;
```

- [ ] **Step 4: Typecheck**

Run from `[autumn]/shared`:

```bash
cd /Users/nikrabaev/Work/personal/autumn/shared && bun ts
```
Expected: zero new errors in `genModels/processorSchemas.ts` (pre-existing rebase drift errors elsewhere are tolerated per Task 6's cross-task standard, but **not in this file**).

- [ ] **Step 5: Commit (autumn repo)**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add shared/models/genModels/processorSchemas.ts && git commit -m "feat(shared): add paddle_client_token to PaddleProcessorConfig

Adds public client-side tokens (live + sandbox) used by @paddle/paddle-js
in browser-side checkout. Adds PaddlePublicConfigSchema for the sanitized
shape exposed via GET /organization.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.2 — `BillingResponse`: add `paddle_checkout` field

**Repo:** `[autumn]`.

**Files:**
- Modify: `shared/api/billing/common/billingResponse.ts`

- [ ] **Step 1: Read current schema**

```bash
sed -n '21,69p' /Users/nikrabaev/Work/personal/autumn/shared/api/billing/common/billingResponse.ts
```
Expected: prints `BillingResponseSchema` + `BillingResponse` type.

- [ ] **Step 2: Add `PaddleCheckoutResponseSchema` + extend `BillingResponseSchema`**

In `shared/api/billing/common/billingResponse.ts`, add (above `BillingResponseSchema`):

```typescript
export const PaddleCheckoutResponseSchema = z.object({
	transaction_id: z.string().meta({
		description: "The Paddle transaction ID. Pass to Paddle.Checkout.open({ transactionId }) to render the inline overlay.",
	}),
	items: z
		.array(
			z.object({
				price_id: z.string().meta({
					description: "The Paddle price ID.",
				}),
				quantity: z.number().int().meta({
					description: "Quantity of this line item.",
				}),
			}),
		)
		.meta({
			description: "Items in the transaction. Useful when constructing inline checkouts without a transaction ID.",
		}),
	customer: z
		.object({
			email: z.string().meta({
				description: "The buyer's email; pre-fills the Paddle overlay.",
			}),
		})
		.meta({
			description: "Customer info to pre-fill the overlay.",
		}),
});

export type PaddleCheckoutResponse = z.infer<typeof PaddleCheckoutResponseSchema>;
```

Then extend `BillingResponseSchema` by adding **as a new optional field at the end of the object**:

```typescript
	paddle_checkout: PaddleCheckoutResponseSchema.optional().meta({
		description: "Paddle-specific checkout payload. Present only when the org's billing_provider is 'paddle' and a transaction was created.",
	}),
```

- [ ] **Step 3: Verify the type compiles**

```bash
cd /Users/nikrabaev/Work/personal/autumn/shared && bun ts
```
Expected: no new errors in `billingResponse.ts`.

- [ ] **Step 4: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add shared/api/billing/common/billingResponse.ts && git commit -m "feat(shared): add paddle_checkout field to BillingResponse

Optional field carrying transaction_id + items + customer.email so the
demo (and any other client) can drive @paddle/paddle-js's
Paddle.Checkout.open. Stripe responses are unchanged.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.3 — Server: write the failing response-shape test

**Repo:** `[autumn]`. TDD: red → green.

**Files:**
- Create: `server/tests/scenarios/paddle/checkout/paddle-checkout-response-shape.test.ts`

- [ ] **Step 1: Read the existing paddle checkout test as a template**

```bash
cat /Users/nikrabaev/Work/personal/autumn/server/tests/scenarios/paddle/checkout/paddle-checkout.test.ts
```
Expected: shows the `initScenario` + `s.provider({ type: ProcessorType.Paddle })` pattern.

- [ ] **Step 2: Write the failing test**

Create `server/tests/scenarios/paddle/checkout/paddle-checkout-response-shape.test.ts`:

```typescript
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/checkout: response includes paddle_checkout block", () => {
	const customerId = "paddle-checkout-shape";

	const messagesItem = items.monthlyMessages({ includedUsage: 100 });
	const proProduct = products.base({
		id: "pro",
		items: [messagesItem],
	});

	test("paid attach for a Paddle org returns paddle_checkout with transaction_id, items, customer.email", async () => {
		const { autumnV1 } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({ email: "buyer@example.com" }),
			],
			actions: [],
		});

		const result = (await autumnV1.attach({
			customer_id: customerId,
			product_id: `pro_${customerId}`,
		})) as {
			payment_url?: string | null;
			paddle_checkout?: {
				transaction_id: string;
				items: Array<{ price_id: string; quantity: number }>;
				customer: { email: string };
			};
		};

		expect(result.paddle_checkout).toBeDefined();
		expect(result.paddle_checkout?.transaction_id).toMatch(/^txn_/);
		expect(result.paddle_checkout?.items.length).toBeGreaterThan(0);
		expect(result.paddle_checkout?.items[0].price_id).toMatch(/^pri_/);
		expect(result.paddle_checkout?.customer.email).toBe("buyer@example.com");
		// payment_url is still surfaced as a redirect fallback
		expect(typeof result.payment_url).toBe("string");
	});

	test("free attach for a Paddle org has paddle_checkout undefined", async () => {
		const freeCustomerId = `${customerId}-free`;
		const freeProduct = products.base({
			id: "free",
			items: [items.monthlyMessages({ includedUsage: 5 })],
		});

		const { autumnV1 } = await initScenario({
			customerId: freeCustomerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [freeProduct] }),
				s.customer({ email: "free@example.com" }),
			],
			actions: [],
		});

		const result = (await autumnV1.attach({
			customer_id: freeCustomerId,
			product_id: `free_${freeCustomerId}`,
		})) as { paddle_checkout?: unknown };

		expect(result.paddle_checkout).toBeUndefined();
	});
});
```

- [ ] **Step 3: Run the test, confirm it fails**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/checkout/paddle-checkout-response-shape.test.ts
```
Expected: FAIL with `expect(result.paddle_checkout).toBeDefined()` — currently `billingResultToResponse` does not emit a `paddle_checkout` field.

- [ ] **Step 4: Commit the failing test**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add server/tests/scenarios/paddle/checkout/paddle-checkout-response-shape.test.ts && git commit -m "test(server): assert paddle_checkout shape on attach response

Failing test that locks in the contract: attach for a Paddle org returns
paddle_checkout with transaction_id, items, and customer.email; free
attach returns no paddle_checkout. Fix lands in the next commit.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.4 — Server: emit `paddle_checkout` in `billingResultToResponse`

**Repo:** `[autumn]`.

**Files:**
- Modify: `server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts`

- [ ] **Step 1: Edit the file to add Paddle-aware branches**

Open `server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts`. Use targeted `Edit`s — do **not** overwrite the whole file. The two changes needed are:

1. Insert the `buildPaddleCheckout` helper above `billingResultToResponse`.
2. Add the `paddleCheckoutUrl` extraction, re-prioritise the `paymentUrl` ternary chain (Paddle now sits above Stripe checkout), and add `paddle_checkout: paddleCheckout` to the returned object.

The full target shape after both edits:

```typescript
import type {
	BillingContext,
	BillingResult,
	PaddleCheckoutResponse,
} from "@autumn/shared";
import {
	type BillingResponse,
	checkoutToUrl,
	stripeToAtmnAmount,
} from "@autumn/shared";
import type { Transaction } from "@paddle/paddle-node-sdk";

/**
 * Build the optional paddle_checkout payload from the provider result.
 * Returns undefined if the result is not a Paddle transaction.
 */
const buildPaddleCheckout = ({
	billingContext,
	billingResult,
}: {
	billingContext: BillingContext;
	billingResult: BillingResult;
}): PaddleCheckoutResponse | undefined => {
	const providerResult = billingResult.provider as
		| { paddleTransaction?: Transaction }
		| undefined;
	const paddleTransaction = providerResult?.paddleTransaction;
	if (!paddleTransaction) return undefined;

	const items = (paddleTransaction.items ?? []).map((item) => {
		// SDK item shape: { price: { id: string }, quantity: number }
		// Tolerate either `price.id` or a flat `priceId` for forward compatibility.
		const flat = item as unknown as { priceId?: string; price?: { id?: string }; quantity?: number };
		const priceId = flat.price?.id ?? flat.priceId ?? "";
		return {
			price_id: priceId,
			quantity: flat.quantity ?? 1,
		};
	});

	const email =
		(paddleTransaction as { customer?: { email?: string } }).customer?.email ??
		billingContext.fullCustomer.email ??
		"";

	return {
		transaction_id: paddleTransaction.id,
		items,
		customer: { email },
	};
};

export const billingResultToResponse = ({
	billingContext,
	billingResult,
}: {
	billingContext: BillingContext;
	billingResult: BillingResult;
}): BillingResponse => {
	const { fullCustomer } = billingContext;

	const customerId = fullCustomer.id ?? fullCustomer.internal_id;

	const stripeInvoice = billingResult.stripe.stripeInvoice;
	const stripeCheckoutSession = billingResult.stripe.stripeCheckoutSession;
	const autumnCheckout = billingResult.autumn?.checkout;
	const paddleCheckoutUrl = (
		billingResult.provider as { checkoutUrl?: string } | undefined
	)?.checkoutUrl;

	// Canonical resolution order (this task owns the priority):
	// 1. Autumn-hosted checkout (free path)
	// 2. provider.checkoutUrl (Paddle hosted-checkout URL)
	// 3. stripeCheckoutSession.url (Stripe Checkout session)
	// 4. Stripe invoice hosted_invoice_url
	// 5. null
	const paymentUrl = autumnCheckout
		? checkoutToUrl({
				action: autumnCheckout.action,
				checkoutId: autumnCheckout.id,
			})
		: paddleCheckoutUrl
			? paddleCheckoutUrl
			: stripeCheckoutSession?.url
				? stripeCheckoutSession.url
				: stripeInvoice?.status === "open" && stripeInvoice.hosted_invoice_url
					? stripeInvoice.hosted_invoice_url
					: null;

	const paddleCheckout = buildPaddleCheckout({ billingContext, billingResult });

	return {
		customer_id: customerId,
		entity_id: fullCustomer.entity?.id ?? undefined,
		invoice: stripeInvoice
			? {
					status: stripeInvoice.status,
					stripe_id: stripeInvoice.id,
					total: stripeToAtmnAmount({
						amount: stripeInvoice.total,
						currency: stripeInvoice.currency,
					}),
					currency: stripeInvoice.currency,
					hosted_invoice_url: stripeInvoice.hosted_invoice_url ?? null,
				}
			: undefined,
		payment_url: paymentUrl,
		required_action: billingResult.stripe.requiredAction,
		paddle_checkout: paddleCheckout,
	} satisfies BillingResponse;
};
```

- [ ] **Step 2: Verify the test now passes**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/checkout/paddle-checkout-response-shape.test.ts
```
Expected: PASS — both tests green.

- [ ] **Step 3: Re-run the existing paddle checkout test to confirm no regression**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/checkout/paddle-checkout.test.ts
```
Expected: PASS.

- [ ] **Step 4: Typecheck the touched file**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep "billingResultToResponse" | head -10
```
Expected: empty output (no errors mentioning the file).

- [ ] **Step 5: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add server/src/internal/billing/v2/utils/billingResult/billingResultToResponse.ts && git commit -m "feat(server): emit paddle_checkout in billingResultToResponse

When the billing result carries a paddleTransaction, surface the
transaction id, items, and buyer email under paddle_checkout, and
prefer the Paddle hosted-checkout URL as the redirect fallback.
Stripe responses are unchanged.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.5 — Server: write the failing public-config test

**Repo:** `[autumn]`. TDD: red → green.

**Files:**
- Create: `server/tests/scenarios/paddle/orgs/paddle-public-config.test.ts`

- [ ] **Step 1: Confirm the path doesn't already exist**

```bash
ls /Users/nikrabaev/Work/personal/autumn/server/tests/scenarios/paddle/orgs 2>/dev/null
```
Expected: directory does not exist (will be created by the test).

- [ ] **Step 2: Write the failing test**

Create `server/tests/scenarios/paddle/orgs/paddle-public-config.test.ts`:

```typescript
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/orgs: GET /organization exposes sanitized paddle config", () => {
	test("response includes paddle.client_token and paddle.env; never api_key or webhook_secret", async () => {
		const { autumnInternal } = await initScenario({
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

		const orgResponse = await autumnInternal.get("/v1/organization");
		const paddle = orgResponse.processor_configs?.paddle;

		expect(paddle).toBeDefined();
		expect(paddle.connected).toBe(true);
		expect(paddle.env).toBe("sandbox");
		expect(paddle.client_token).toBe("test_pubtoken_abc123");

		// Secret keys MUST NOT leak
		const json = JSON.stringify(orgResponse);
		expect(json).not.toContain("pdl_apikey_secret_value");
		expect(json).not.toContain("pdl_sandbox_apikey_secret_value");
		expect(json).not.toContain("pdl_ntfset_secret_value");
		expect(json).not.toContain("pdl_ntfset_sandbox_secret_value");
	});
});
```

> **Note:** `s.provider({ type, paddleConfig })` is provided by sub-task 6.0, which lands earlier. If for any reason 6.0 was skipped, stop and run it before this test. `autumnInternal` is the authenticated dashboard client — confirm the helper exists; if it's named differently (e.g. `internalClient`), align this test with the actual helper.

- [ ] **Step 3: Run the test, confirm it fails**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/orgs/paddle-public-config.test.ts
```
Expected: FAIL — `processor_configs.paddle` does not exist on the org response yet.

- [ ] **Step 4: Commit failing test**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add server/tests/scenarios/paddle/orgs/paddle-public-config.test.ts && git commit -m "test(server): assert GET /organization exposes sanitized paddle config

Failing test that locks in the contract: paddle.client_token + paddle.env
are present on the public org response; api_key and webhook_secret never
leak. Fix lands in the next commit.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.6 — Server: extend `FrontendOrg` + `createOrgResponse` with `paddle` block

**Repo:** `[autumn]`.

**Files:**
- Modify: `shared/models/orgModels/frontendOrg.ts`
- Modify: `server/src/internal/orgs/orgUtils.ts`

- [ ] **Step 1: Extend `FrontendOrgSchema`**

In `shared/models/orgModels/frontendOrg.ts`, add a sibling block to `vercel` and `revenuecat` inside `processor_configs`. Replace the existing `processor_configs: z.object({ ... })` block with:

```typescript
	processor_configs: z.object({
		vercel: z.object({
			connected: z.boolean(),
			client_integration_id: z.string().optional(),
			client_secret: z.string().optional(),
			webhook_url: z.string().optional(),
			custom_payment_method: z.string().optional(),
			marketplace_mode: z.enum(VercelMarketplaceMode).optional(),
			allowed_product_ids_live: z.array(z.string()).optional(),
			allowed_product_ids_sandbox: z.array(z.string()).optional(),
		}),
		revenuecat: z.object({
			connected: z.boolean(),
			api_key: z.string().optional(),
			sandbox_api_key: z.string().optional(),
			project_id: z.string().optional(),
			sandbox_project_id: z.string().optional(),
			webhook_secret: z.string().optional(),
			sandbox_webhook_secret: z.string().optional(),
		}),
		paddle: z.object({
			connected: z.boolean(),
			env: z.enum(["sandbox", "production"]),
			client_token: z.string().nullable(),
		}),
	}),
```

- [ ] **Step 2: Extend `createOrgResponse`**

In `server/src/internal/orgs/orgUtils.ts`, find the `processor_configs: { vercel: {...}, revenuecat: {...} }` literal in `createOrgResponse`. Add a `paddle` block as a sibling:

```typescript
			paddle: {
				connected: org.paddle_connected ?? false,
				env: env === AppEnv.Live ? "production" : "sandbox",
				client_token:
					(env === AppEnv.Live
						? (org.paddle_config as PaddleProcessorConfig | null | undefined)
								?.paddle_client_token
						: (org.paddle_config as PaddleProcessorConfig | null | undefined)
								?.sandbox_paddle_client_token) ?? null,
			},
```

Add `PaddleProcessorConfig` to the existing `@autumn/shared` import at the top of `orgUtils.ts` (alongside `Organization`, `OrgConfig`, etc.).

- [ ] **Step 3: Run the test from 6.5**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/orgs/paddle-public-config.test.ts
```
Expected: PASS.

- [ ] **Step 4: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "(orgUtils|frontendOrg)\.ts" | head
```
Expected: no errors mentioning these files.

- [ ] **Step 5: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add shared/models/orgModels/frontendOrg.ts server/src/internal/orgs/orgUtils.ts && git commit -m "feat(server): expose paddle.client_token + env on GET /organization

Adds a sanitized 'paddle' block to processor_configs in the public org
response. Includes only client_token (live or sandbox depending on
ctx.env) and env. The api_key, sandbox_api_key, webhook_secret, and
sandbox_webhook_secret are never included.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.7 — Server: persist + read `paddle_client_token` in handlers

**Repo:** `[autumn]`.

**Files:**
- Modify: `server/src/internal/orgs/handlers/paddleHandlers/handlePaddleApiKeySetup.ts`
- Modify: `server/src/internal/orgs/handlers/paddleHandlers/handleGetPaddleConfig.ts`

- [ ] **Step 1: Extend `handlePaddleApiKeySetup` to persist client tokens**

In `handlePaddleApiKeySetup.ts`, expand the merged `PaddleProcessorConfig` literal so it carries the new fields. Replace the `merged` block with:

```typescript
		const merged: PaddleProcessorConfig = {
			api_key: body.api_key ?? existing.api_key ?? "",
			sandbox_api_key: body.sandbox_api_key ?? existing.sandbox_api_key,
			webhook_secret: body.webhook_secret ?? existing.webhook_secret ?? "",
			sandbox_webhook_secret:
				body.sandbox_webhook_secret ?? existing.sandbox_webhook_secret,
			success_url: body.success_url ?? existing.success_url,
			sandbox_success_url:
				body.sandbox_success_url ?? existing.sandbox_success_url,
			paddle_client_token:
				body.paddle_client_token ?? existing.paddle_client_token,
			sandbox_paddle_client_token:
				body.sandbox_paddle_client_token ?? existing.sandbox_paddle_client_token,
		};
```

The connectivity check (`liveReady` / `sandboxReady`) remains as-is — the client token is **not** required to mark the org as connected (so existing orgs without it still work). However, surface a soft warning by adding (just before the `await ctx.db.update(...)`):

```typescript
		// Note: client_token is optional but required for the demo / browser
		// to drive Paddle.js. We log a warning, not a hard error, to keep
		// existing setups working.
		if (liveReady && !merged.paddle_client_token) {
			ctx.logger.warn(
				`Paddle live connected for org ${ctx.org.id} but no paddle_client_token configured; browser checkout (Paddle.js) will not work without it`,
			);
		}
		if (sandboxReady && !merged.sandbox_paddle_client_token) {
			ctx.logger.warn(
				`Paddle sandbox connected for org ${ctx.org.id} but no sandbox_paddle_client_token configured; browser checkout (Paddle.js) will not work without it`,
			);
		}
```

- [ ] **Step 2: Extend `handleGetPaddleConfig` to expose `has_*_client_token` flags**

In `handleGetPaddleConfig.ts`, replace the success-case `c.json` body with:

```typescript
		// Return sanitized config (mask API keys; never return raw secrets)
		return c.json({
			connected: ctx.org.paddle_connected ?? false,
			has_api_key: Boolean(paddleConfig.api_key),
			has_sandbox_api_key: Boolean(paddleConfig.sandbox_api_key),
			has_webhook_secret: Boolean(paddleConfig.webhook_secret),
			has_sandbox_webhook_secret: Boolean(paddleConfig.sandbox_webhook_secret),
			has_client_token: Boolean(paddleConfig.paddle_client_token),
			has_sandbox_client_token: Boolean(paddleConfig.sandbox_paddle_client_token),
		});
```

- [ ] **Step 3: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep "paddleHandlers" | head
```
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add server/src/internal/orgs/handlers/paddleHandlers/handlePaddleApiKeySetup.ts server/src/internal/orgs/handlers/paddleHandlers/handleGetPaddleConfig.ts && git commit -m "feat(server): persist paddle_client_token via /v1/organization/paddle

Accept paddle_client_token + sandbox_paddle_client_token on POST.
Expose has_(_sandbox)_client_token on GET. Soft-warn (no error) when
the api_key+webhook_secret are configured but the client_token is
missing — existing connected orgs are preserved.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.8 — `vite/`: extend `usePaddleConfigQuery` interface

**Repo:** `[autumn]`.

**Files:**
- Modify: `vite/src/hooks/queries/usePaddleConfigQuery.tsx`

- [ ] **Step 1: Extend the `PaddleConfig` interface**

In `vite/src/hooks/queries/usePaddleConfigQuery.tsx`, replace the `PaddleConfig` interface with:

```typescript
interface PaddleConfig {
	connected: boolean;
	has_api_key: boolean;
	has_sandbox_api_key: boolean;
	has_webhook_secret: boolean;
	has_sandbox_webhook_secret: boolean;
	has_client_token: boolean;
	has_sandbox_client_token: boolean;
}
```

- [ ] **Step 2: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep "usePaddleConfigQuery" | head
```
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add vite/src/hooks/queries/usePaddleConfigQuery.tsx && git commit -m "feat(vite): extend usePaddleConfigQuery with client_token flags

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.9 — `vite/`: write failing UI test for client-token row

**Repo:** `[autumn]`. TDD: red → green.

**Files:**
- Create: `vite/tests/views/developer/configure-paddle/configure-paddle-client-token.test.ts`

- [ ] **Step 1: Inspect existing vite test patterns**

```bash
ls /Users/nikrabaev/Work/personal/autumn/vite/tests/components/forms/attach-v2/utils/ && cat /Users/nikrabaev/Work/personal/autumn/vite/tests/utils/link-utils.test.ts | head -20
```
Expected: shows `bun:test` style with pure-function tests. The existing tests are pure-function unit tests — no React-rendering tests in the suite. We'll therefore extract a pure helper from `ConfigurePaddle` and test the helper.

- [ ] **Step 2: Plan the helper extraction**

The dialog send-payload logic in `ConfigurePaddle.tsx` is currently inline. We will extract a pure function `buildPaddleConfigPayload({ field, isLive, value })` that returns the right `Partial<PaddleProcessorConfig>` body to POST. This function is the unit under test.

- [ ] **Step 3: Write the failing test**

Create `vite/tests/views/developer/configure-paddle/configure-paddle-client-token.test.ts`:

```typescript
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
```

- [ ] **Step 4: Run the test, confirm it fails (file not found)**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/developer/configure-paddle/configure-paddle-client-token.test.ts
```
Expected: FAIL with "Cannot find module '@/views/developer/configure-paddle/buildPaddleConfigPayload'".

- [ ] **Step 5: Commit failing test**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add vite/tests/views/developer/configure-paddle/configure-paddle-client-token.test.ts && git commit -m "test(vite): assert ConfigurePaddle payload helper handles client_token

Failing test for the extracted pure helper. Implementation lands in
the next commit.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.10 — `vite/`: implement `buildPaddleConfigPayload` + add UI row

**Repo:** `[autumn]`.

**Files:**
- Create: `vite/src/views/developer/configure-paddle/buildPaddleConfigPayload.ts`
- Modify: `vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx`

- [ ] **Step 1: Create the helper**

Create `vite/src/views/developer/configure-paddle/buildPaddleConfigPayload.ts`:

```typescript
import type { UpsertPaddleProcessorConfig } from "@autumn/shared";

export type PaddleConfigField = "api_key" | "webhook_secret" | "client_token";

/** Map a (field, env) pair to the right key in the PATCH body. */
export const buildPaddleConfigPayload = ({
	field,
	isLive,
	value,
}: {
	field: PaddleConfigField;
	isLive: boolean;
	value: string;
}): UpsertPaddleProcessorConfig => {
	switch (field) {
		case "api_key":
			return isLive ? { api_key: value } : { sandbox_api_key: value };
		case "webhook_secret":
			return isLive
				? { webhook_secret: value }
				: { sandbox_webhook_secret: value };
		case "client_token":
			return isLive
				? { paddle_client_token: value }
				: { sandbox_paddle_client_token: value };
	}
};
```

- [ ] **Step 2: Run the helper test, confirm green**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/developer/configure-paddle/configure-paddle-client-token.test.ts
```
Expected: PASS.

- [ ] **Step 3: Wire the helper + a third row into `ConfigurePaddle.tsx`**

In `vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx`, refactor the three save handlers to use the helper, and add a third row + dialog for the client token. Replace the file body (preserve imports + add the helper import) with:

```tsx
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/v2/buttons/Button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/v2/cards/Card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/v2/dialogs/Dialog";
import { FormLabel } from "@/components/v2/form/FormLabel";
import { Input } from "@/components/v2/inputs/Input";
import { usePaddleConfigQuery } from "@/hooks/queries/usePaddleConfigQuery";
import { useAxiosInstance } from "@/services/useAxiosInstance";
import { useEnv } from "@/utils/envUtils";
import { getBackendErr } from "@/utils/genUtils";
import LoadingScreen from "@/views/general/LoadingScreen";
import {
	buildPaddleConfigPayload,
	type PaddleConfigField,
} from "./buildPaddleConfigPayload";

type DialogState = { field: PaddleConfigField; value: string } | null;

export const ConfigurePaddle = () => {
	const { paddleConfig, isLoading, refetch } = usePaddleConfigQuery();
	const axiosInstance = useAxiosInstance();
	const env = useEnv();

	const [dialog, setDialog] = useState<DialogState>(null);
	const [saving, setSaving] = useState(false);

	const isLive = env === "live";
	const dashboardUrl = isLive
		? "https://vendors.paddle.com"
		: "https://sandbox-vendors.paddle.com";

	const has = {
		api_key: isLive
			? paddleConfig?.has_api_key
			: paddleConfig?.has_sandbox_api_key,
		webhook_secret: isLive
			? paddleConfig?.has_webhook_secret
			: paddleConfig?.has_sandbox_webhook_secret,
		client_token: isLive
			? paddleConfig?.has_client_token
			: paddleConfig?.has_sandbox_client_token,
	} as const;

	const labelFor = (field: PaddleConfigField) => {
		const sandboxPrefix = isLive ? "" : "Sandbox ";
		return field === "api_key"
			? `${sandboxPrefix}API Key`
			: field === "webhook_secret"
				? `${sandboxPrefix}Webhook Secret`
				: `${sandboxPrefix}Client Token`;
	};

	const placeholderFor = (field: PaddleConfigField) =>
		field === "api_key"
			? "pdl_..."
			: field === "webhook_secret"
				? "pdl_ntfset_..."
				: isLive
					? "live_..."
					: "test_...";

	const dialogDescription = (field: PaddleConfigField) => {
		if (field === "client_token") {
			return (
				<>
					Enter the {isLive ? "live" : "sandbox"} client-side token from the{" "}
					<a
						href={`${dashboardUrl}/authentication`}
						target="_blank"
						rel="noopener noreferrer"
						className="underline text-primary"
					>
						Paddle dashboard
					</a>
					. This is the public token used by @paddle/paddle-js in the browser.
					It is NOT your API key.
				</>
			);
		}
		if (field === "webhook_secret") {
			return (
				<>
					Enter the webhook signing secret from your{" "}
					<a
						href={`${dashboardUrl}/notifications`}
						target="_blank"
						rel="noopener noreferrer"
						className="underline text-primary"
					>
						Paddle notification settings
					</a>
					.
				</>
			);
		}
		return (
			<>
				Enter your {isLive ? "live" : "sandbox"} API key from the{" "}
				<a
					href={`${dashboardUrl}/authentication`}
					target="_blank"
					rel="noopener noreferrer"
					className="underline text-primary"
				>
					Paddle dashboard
				</a>
				.
			</>
		);
	};

	const handleSave = async () => {
		if (!dialog || !dialog.value.trim()) return;
		setSaving(true);
		try {
			const payload = buildPaddleConfigPayload({
				field: dialog.field,
				isLive,
				value: dialog.value,
			});
			await axiosInstance.post("/v1/organization/paddle", payload);
			await refetch();
			setDialog(null);
			toast.success(`${labelFor(dialog.field)} saved`);
		} catch (error) {
			toast.error(
				getBackendErr(error, `Failed to save ${labelFor(dialog.field)}`),
			);
		} finally {
			setSaving(false);
		}
	};

	if (isLoading) return <LoadingScreen />;

	const statusDescription = paddleConfig?.connected
		? "Your Paddle account is connected."
		: "Connect your Paddle account to start accepting payments via Paddle.";

	const fields: PaddleConfigField[] = [
		"api_key",
		"webhook_secret",
		"client_token",
	];

	return (
		<div className="flex flex-col gap-4">
			<div className="max-w-[600px] flex flex-col gap-4">
				<Card className="shadow-none bg-interactive-secondary">
					<CardHeader>
						<CardTitle>Connect your Paddle account</CardTitle>
						<CardDescription>
							{statusDescription}{" "}
							<a
								href={dashboardUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="underline text-primary"
							>
								Visit the Paddle dashboard
							</a>
						</CardDescription>
					</CardHeader>

					<CardContent className="flex flex-col gap-4">
						{fields.map((field) => (
							<div key={field} className="flex flex-col gap-1">
								<FormLabel>
									<span className="text-t2">{labelFor(field)}</span>
								</FormLabel>
								<div className="flex items-center gap-2">
									<span className="text-sm text-t3">
										{has[field] ? "Configured" : "Not configured"}
									</span>
									<Button
										variant="secondary"
										size="sm"
										onClick={() => setDialog({ field, value: "" })}
									>
										{has[field] ? "Update" : "Add"}
									</Button>
								</div>
							</div>
						))}
					</CardContent>
				</Card>
			</div>

			<Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{dialog ? `Paddle ${labelFor(dialog.field)}` : ""}
						</DialogTitle>
						<DialogDescription>
							{dialog ? dialogDescription(dialog.field) : null}
						</DialogDescription>
					</DialogHeader>
					<Input
						value={dialog?.value ?? ""}
						onChange={(e) =>
							setDialog((prev) =>
								prev ? { ...prev, value: e.target.value } : prev,
							)
						}
						placeholder={dialog ? placeholderFor(dialog.field) : ""}
						type={dialog?.field === "client_token" ? "text" : "password"}
					/>
					<DialogFooter>
						<Button
							variant="primary"
							onClick={handleSave}
							isLoading={saving}
							disabled={!dialog?.value.trim()}
						>
							Save
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
};
```

- [ ] **Step 4: Lint + typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn && bunx biome check vite/src/views/developer/configure-paddle/
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep "configure-paddle" | head
```
Expected: biome reports zero errors in this folder; typecheck reports zero errors mentioning these files.

- [ ] **Step 5: Re-run helper test**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/developer/configure-paddle/
```
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/nikrabaev/Work/personal/autumn && git add vite/src/views/developer/configure-paddle/buildPaddleConfigPayload.ts vite/src/views/developer/configure-paddle/ConfigurePaddle.tsx && git commit -m "feat(vite): add Client Token row to ConfigurePaddle

Adds a third configuration row + dialog for the public client_token
used by @paddle/paddle-js. Refactors the three save handlers through
a shared, unit-tested helper buildPaddleConfigPayload.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.11 — Demo backend: add `/api/billing-config` proxy

**Repo:** `[demo-be]`. Commits land in `~/autumn-demo`, NOT in the autumn repo.

**Files:**
- Modify: `~/autumn-demo/backend/server.js`

- [ ] **Step 1: Add the endpoint**

Open `/Users/nikrabaev/autumn-demo/backend/server.js`. Add this handler immediately after the `/health` handler:

```javascript
app.get("/api/billing-config", async (_req, res) => {
  try {
    const upstream = await fetch(`${AUTUMN_URL}/v1/organization`, {
      headers: { Authorization: `Bearer ${AUTUMN_SECRET_KEY}` },
    });
    if (!upstream.ok) {
      const body = await upstream.text();
      return res.status(upstream.status).json({ error: body });
    }
    const org = await upstream.json();
    res.json({
      billingProvider: org.billing_provider, // "stripe" | "paddle" | null
      paddle: org.processor_configs?.paddle ?? null,
    });
  } catch (err) {
    console.error("billing-config failed:", err);
    res.status(500).json({ error: err?.message || "billing-config failed" });
  }
});
```

- [ ] **Step 2: Manually verify against the autumn server**

(Assume the user is already running both `autumn server` on `:8080` and `autumn-demo backend` on `:4000`.)

Ask the user (do not start the dev server yourself per CLAUDE.md): _"Hit `curl http://localhost:4000/api/billing-config` and paste the response."_

Expected response shape:
```json
{
  "billingProvider": "paddle",
  "paddle": {
    "connected": true,
    "env": "sandbox",
    "client_token": "test_..."
  }
}
```
Expected: no `api_key`, no `webhook_secret` anywhere in the response.

- [ ] **Step 3: Commit (demo repo)**

```bash
cd /Users/nikrabaev/autumn-demo && git add backend/server.js && git commit -m "feat(backend): add GET /api/billing-config proxy

Exposes the sanitized billing_provider + paddle public config
(client_token + env) to the browser. Uses the secret key on the
server side; never returns api_key or webhook_secret.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.12 — Demo backend: add `/api/attach` proxy

**Repo:** `[demo-be]`.

**Files:**
- Modify: `~/autumn-demo/backend/server.js`

- [ ] **Step 1: Add the endpoint**

In `/Users/nikrabaev/autumn-demo/backend/server.js`, immediately after `/api/billing-config`, append:

```javascript
app.post("/api/attach", async (req, res) => {
  try {
    const upstream = await fetch(`${AUTUMN_URL}/v1/attach`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${AUTUMN_SECRET_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        customer_id: DEMO_CUSTOMER_ID,
        ...(req.body ?? {}),
      }),
    });
    const body = await upstream.text();
    // Pass through status + raw body so paddle_checkout (an unknown field
    // for autumn-js) is not stripped on its way to the browser.
    res
      .status(upstream.status)
      .type(upstream.headers.get("content-type") ?? "application/json")
      .send(body);
  } catch (err) {
    console.error("attach proxy failed:", err);
    res.status(500).json({ error: err?.message || "attach failed" });
  }
});
```

- [ ] **Step 2: Manually verify**

Ask the user: _"With the demo running, hit POST `/api/attach` with body `{ "product_id": "<your-paddle-plan-id>" }` and paste the response."_

Expected: the JSON body includes `paddle_checkout: { transaction_id, items, customer: { email } }` for a Paddle org with a paid plan, OR `paddle_checkout: undefined` for free attaches.

- [ ] **Step 3: Commit**

```bash
cd /Users/nikrabaev/autumn-demo && git add backend/server.js && git commit -m "feat(backend): add POST /api/attach raw-passthrough proxy

The autumn-js SDK strips unknown fields when parsing AttachResponse.
This passthrough lets the demo frontend read paddle_checkout (a
field unknown to the published SDK) without modifying the SDK.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.13 — Demo frontend: install `@paddle/paddle-js`

**Repo:** `[demo-fe]`.

**Files:**
- Modify: `~/autumn-demo/frontend/package.json`
- Modify: `~/autumn-demo/frontend/package-lock.json`

- [ ] **Step 1: Install the dependency**

Run from `[demo-fe]`:

```bash
cd /Users/nikrabaev/autumn-demo/frontend && npm install @paddle/paddle-js@^1.6.4
```
Expected: `package.json` adds `"@paddle/paddle-js": "^1.6.4"` under `dependencies`. `package-lock.json` updated.

- [ ] **Step 2: Verify the import resolves**

```bash
cd /Users/nikrabaev/autumn-demo/frontend && node -e "import('@paddle/paddle-js').then(m => console.log(Object.keys(m).slice(0, 5)))"
```
Expected: prints an array including at least `'initializePaddle'` and `'getPaddleInstance'` — confirms the module loaded.

- [ ] **Step 3: Commit (demo repo)**

```bash
cd /Users/nikrabaev/autumn-demo && git add frontend/package.json frontend/package-lock.json && git commit -m "deps(frontend): add @paddle/paddle-js@^1.6.4

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.14 — Demo frontend: add `useBillingConfig` hook

**Repo:** `[demo-fe]`.

**Files:**
- Create: `~/autumn-demo/frontend/src/useBillingConfig.js`

- [ ] **Step 1: Write the hook**

Create `/Users/nikrabaev/autumn-demo/frontend/src/useBillingConfig.js`:

```javascript
import { useEffect, useState } from "react";

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || "http://localhost:4000";

/**
 * Fetch the demo's sanitized billing config from the backend proxy.
 * Returns { billingProvider, paddle, isLoading, error }.
 */
export function useBillingConfig() {
  const [state, setState] = useState({
    billingProvider: null,
    paddle: null,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    fetch(`${BACKEND_URL}/api/billing-config`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setState({
          billingProvider: data.billingProvider,
          paddle: data.paddle,
          isLoading: false,
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({
          billingProvider: null,
          paddle: null,
          isLoading: false,
          error: err,
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
```

- [ ] **Step 2: Commit**

```bash
cd /Users/nikrabaev/autumn-demo && git add frontend/src/useBillingConfig.js && git commit -m "feat(frontend): add useBillingConfig hook

Fetches /api/billing-config; exposes billingProvider + paddle public
config to React.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.15 — Demo frontend: add `usePaddle` hook

**Repo:** `[demo-fe]`.

**Files:**
- Create: `~/autumn-demo/frontend/src/usePaddle.js`

- [ ] **Step 1: Write the hook**

Create `/Users/nikrabaev/autumn-demo/frontend/src/usePaddle.js`:

```javascript
import { useEffect, useState } from "react";
import { initializePaddle } from "@paddle/paddle-js";

/**
 * Initialize Paddle.js once per (env, token) pair. Returns the Paddle
 * instance, or null while loading or if config is missing.
 *
 * @param {{ env: "sandbox" | "production", token: string | null } | null} paddleConfig
 * @param {{ onSuccess?: () => void, onClose?: () => void }} [callbacks]
 */
export function usePaddle(paddleConfig, callbacks = {}) {
  const [paddle, setPaddle] = useState(null);

  // Re-init only when the env or token changes.
  const env = paddleConfig?.env ?? null;
  const token = paddleConfig?.client_token ?? null;

  useEffect(() => {
    if (!env || !token) {
      setPaddle(null);
      return;
    }
    let cancelled = false;
    initializePaddle({
      environment: env,
      token,
      eventCallback: (event) => {
        if (event.name === "checkout.completed") callbacks.onSuccess?.();
        if (event.name === "checkout.closed") callbacks.onClose?.();
      },
    })
      .then((instance) => {
        if (cancelled) return;
        setPaddle(instance ?? null);
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error("Failed to initialize Paddle.js:", err);
        if (!cancelled) setPaddle(null);
      });
    return () => {
      cancelled = true;
    };
    // We intentionally exclude callbacks from deps: they may be inline
    // arrow functions and re-initializing Paddle on every render is wrong.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [env, token]);

  return paddle;
}
```

- [ ] **Step 2: Commit**

```bash
cd /Users/nikrabaev/autumn-demo && git add frontend/src/usePaddle.js && git commit -m "feat(frontend): add usePaddle hook (lazy initializePaddle)

Initializes @paddle/paddle-js exactly once per (env, token) pair.
Wires checkout.completed / checkout.closed events to caller-supplied
callbacks. Returns the Paddle instance once ready, null otherwise.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.16 — Demo frontend: branch `handleAttach` on `billingProvider`

**Repo:** `[demo-fe]`.

**Files:**
- Modify: `~/autumn-demo/frontend/src/App.jsx`

- [ ] **Step 1: Replace `App.jsx` with a Paddle-aware version**

Open `/Users/nikrabaev/autumn-demo/frontend/src/App.jsx`. The only logic that changes is:
1. Import `useBillingConfig` and `usePaddle`.
2. Build a `paddle` instance from the public config.
3. Replace `handleAttach` with a branch on `billingConfig.billingProvider`.

Make exactly these targeted edits. **At the top of the file**, replace the existing imports block with:

```javascript
import { useMemo, useState } from "react";
import { useCustomer, useListPlans } from "autumn-js/react";
import { useBillingConfig } from "./useBillingConfig";
import { usePaddle } from "./usePaddle";
```

Inside the `App` component, **after** the line `const [toast, setToast] = useState(null);`, insert:

```javascript
  const billingConfig = useBillingConfig();
  const paddle = usePaddle(
    billingConfig.paddle && billingConfig.paddle.client_token
      ? {
          env: billingConfig.paddle.env,
          client_token: billingConfig.paddle.client_token,
        }
      : null,
    {
      onSuccess: () => {
        showToast("✓ Checkout complete — refreshing…", "success");
        // Webhook is source of truth; just refetch optimistically.
        customer.refetch();
      },
      onClose: () => {
        setBusyPlanId(null);
      },
    }
  );
```

Then **replace the entire `handleAttach` function** with:

```javascript
  const handleAttach = async (plan) => {
    setBusyPlanId(plan.id);
    try {
      // Paddle path: bypass autumn-js so we can read the paddle_checkout
      // field that the SDK currently strips as unknown.
      if (billingConfig.billingProvider === "paddle") {
        const res = await fetch(`${BACKEND_URL}/api/attach`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ product_id: plan.id }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `HTTP ${res.status}`);
        }
        const data = await res.json();

        if (data.paddle_checkout && paddle) {
          showToast(`Opening Paddle checkout for ${plan.name}…`, "info");
          paddle.Checkout.open({
            transactionId: data.paddle_checkout.transaction_id,
          });
          // Don't clear busy here; usePaddle.onClose will.
          return;
        }

        // No paddle_checkout → either free attach or missing client_token.
        if (data.payment_url && !paddle) {
          // Fallback: redirect (works without Paddle.js).
          window.location.href = data.payment_url;
          return;
        }
        showToast(`✓ ${plan.name} is now active`, "success");
        await customer.refetch();
        setBusyPlanId(null);
        return;
      }

      // Stripe path (unchanged).
      const res = await customer.attach({
        planId: plan.id,
        successUrl: window.location.href,
      });
      if (res?.paymentUrl) {
        showToast(`Redirecting to checkout for ${plan.name}…`, "info");
      } else {
        showToast(`✓ ${plan.name} is now active`, "success");
        await customer.refetch();
      }
    } catch (err) {
      console.error(err);
      showToast(`✗ Could not attach ${plan.name}: ${err.message}`, "error");
    } finally {
      // For Paddle, busyPlanId is cleared in onSuccess/onClose.
      if (billingConfig.billingProvider !== "paddle") setBusyPlanId(null);
    }
  };
```

Leave the rest of the file (render JSX, `handleConsume`, `handlePortal`, etc.) unchanged.

- [ ] **Step 2: Smoke build (no dev server)**

Per CLAUDE.md, do not start the dev server yourself. Just confirm Vite parses by running:

```bash
cd /Users/nikrabaev/autumn-demo/frontend && npx vite build --logLevel=error
```
Expected: build succeeds; bundle written to `dist/`. Any lint warnings about unused vars are acceptable but no errors.

- [ ] **Step 3: Commit**

```bash
cd /Users/nikrabaev/autumn-demo && git add frontend/src/App.jsx && git commit -m "feat(frontend): branch attach flow on billing_provider

Stripe orgs keep using customer.attach() + payment_url redirect.
Paddle orgs hit /api/attach, then call paddle.Checkout.open with the
transaction id. Webhooks remain the source of truth for state.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

# Sub-task 6.17 — End-to-end manual verification (sandbox)

**Repo:** N/A — manual.

**Pre-flight (have the user confirm):**
1. Tasks 1–5 are landed and the dev servers are running (autumn server on `:8080`, demo backend on `:4000`, demo frontend on `:5173`). Per CLAUDE.md, **do not start dev servers**.
2. The user has set the Paddle sandbox **client token** in the dashboard (`vite/`'s ConfigurePaddle "Client Token" row). Confirm via:
    ```bash
    curl http://localhost:4000/api/billing-config
    ```
    Expected: `paddle.env === "sandbox"` and `paddle.client_token` is a non-null string starting with `test_`.

- [ ] **Step 1: Confirm autumn server response shape**

Ask the user to attach via the demo (Paddle plan, paid) and capture the network call to `/api/attach` from the browser dev tools. Expected response payload:

```json
{
  "customer_id": "demo-user",
  "payment_url": "https://sandbox-checkout.paddle.com/...",
  "paddle_checkout": {
    "transaction_id": "txn_01...",
    "items": [{ "price_id": "pri_01...", "quantity": 1 }],
    "customer": { "email": "demo@example.com" }
  }
}
```

If `paddle_checkout` is missing, the failure is upstream (Tasks 2/3/4) — stop and surface the issue.

- [ ] **Step 2: Confirm overlay opens**

Have the user click "Get this plan" on a Paddle plan. Expected:
- The Paddle.js overlay opens centered.
- Buyer email pre-filled.
- The line items match the plan.

- [ ] **Step 3: Complete sandbox checkout**

Have the user pay with a Paddle test card (e.g., `4000 0566 5566 5556` per Paddle sandbox docs).

Expected:
- Overlay closes.
- Toast appears: "✓ Checkout complete — refreshing…".
- After ~1–3 s (webhook delivery), the plan card flips to "Active".

If the plan card does not flip to active, check the autumn server logs for `subscription.created` webhook delivery (Task 5).

- [ ] **Step 4: Confirm idempotency**

Have the user click "Get this plan" again on the **same** plan. Expected: a no-op (or "Current plan" disabled state). No duplicate Paddle subscription created.

- [ ] **Step 5: Document the result**

If all manual verification steps pass, the executing agent records this in the per-task plan as the acceptance gate. If any step fails, file a follow-up under Tasks 4 (response) or 5 (webhooks) — do **not** patch the demo to mask upstream bugs.

---

# Sub-task 6.18 — Add a `vite/` typecheck guard for the touched files

**Repo:** `[autumn]`.

- [ ] **Step 1: Run the global typecheck on the touched workspaces**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "(billingResultToResponse|paddleHandlers|orgUtils\.ts|frontendOrg)" | head -30
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep -E "(configure-paddle|usePaddleConfigQuery)" | head -30
```
Expected: both commands print zero lines (no new errors mentioning files we touched). Pre-existing errors elsewhere in the rebased branch are not in scope.

- [ ] **Step 2: Run all paddle server tests once**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/
```
Expected: PASS for all paddle tests (existing + the two new files from sub-tasks 6.3 and 6.5).

- [ ] **Step 3: Run all configure-paddle vite tests**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/developer/configure-paddle/
```
Expected: PASS.

- [ ] **Step 4: No commit for this sub-task** — verification-only.

---

## Cross-task standards (apply to every commit in this plan)

- **Branch:** every commit in `[autumn]` lands on `nikrabaev/paddle-support-rebased`. Demo commits land on `~/autumn-demo`'s default branch (`main` if it exists; otherwise the only branch — confirm before pushing).
- **Type-safety:** `bun ts` clean for the **files touched in each sub-task** (the global typecheck has 1500+ pre-existing errors per the parent plan's note; do not let new errors accumulate in our files).
- **Lint:** `bunx biome check <touched folders>` clean for autumn touched paths. Demo repo has no biome — skip there.
- **Pre-commit hook:** the autumn repo runs `bun ts` as a pre-commit hook (per parent plan); investigate if a sub-task's commit is rejected and fix the root cause. **Do not pass `--no-verify`.**
- **Sandbox safety:** every Paddle call goes through `Environment.sandbox`; never operate against production credentials in this work.

---

## Self-review

**1. Spec coverage** (the parent plan's "Action for the executing agent" + the user's "Decisions to lock in" + "Test cases to cover"):

- "Initialize Paddle.js with the org's `client_token`" → 6.1 (schema) + 6.6 (expose) + 6.7 (persist) + 6.10 (UI) + 6.14/6.15 (demo hooks).
- "Update the demo's subscribe flow: branch on `org.billing_provider`" → 6.16.
- "Stripe → redirect to `paymentUrl` (existing behavior)" → 6.16 keeps the Stripe code path unchanged.
- "Paddle → `Paddle.Checkout.open({ items, customer: { email } })`" → 6.16 uses `transactionId` (the user's preferred path); items + email are still in the response for fallback.
- "Extend the response type accordingly" → 6.2 + 6.4.
- "Handle `checkout.completed` / `checkout.closed`" → 6.15 (`usePaddle` `eventCallback`).
- Decision: store client_token on org → 6.1 + 6.6 + 6.7.
- Decision: sanitize secrets out of public response → 6.5 asserts; 6.6 implements.
- Decision: webhook is source of truth on success → 6.15/6.16 only optimistically refetch.
- Test case 1 (server response shape) → 6.3 + 6.4.
- Test case 2 (`GET /organization` exposes paddle, hides secrets) → 6.5 + 6.6.
- Test case 3 (vitest for ConfigurePaddle round-trip) → 6.9 + 6.10 (using `bun:test` since vite uses `bun:test`, not vitest — mirroring the existing test infra).
- Test case 4 (component test for overlay open) → demo has no test infra; covered by 6.17 manual runbook.
- Test case 5 (Stripe path still redirects) → 6.16 leaves Stripe code unchanged; covered by manual runbook.
- "Add minimal vitest setup OR explicitly call out manual-only" → explicitly called out in 6.17 + the Decisions section.

**2. Placeholder scan** (red flags from the writing-plans skill): grep for "TBD", "fill in", "TODO", "Similar to". None present. Every code step shows the actual code; every test step shows the actual test. The note at 6.5 about `s.provider({ paddleConfig })` mentions extending a test helper inline if needed — that is concrete (extend an optional field that merges into `paddle_config`), not a placeholder.

**3. Type/name consistency:**
- `paddle_client_token` / `sandbox_paddle_client_token` (snake_case in schema, types, and DB) — referenced consistently in 6.1, 6.6, 6.7, 6.10.
- `client_token` (the simpler key in the public config) — referenced consistently in 6.1 (PaddlePublicConfigSchema), 6.6 (frontendOrg), 6.11 (demo backend), 6.14 (useBillingConfig).
- `paddle_checkout` (snake_case in BillingResponse) — 6.2, 6.3, 6.4, 6.12, 6.16.
- `transaction_id` (snake_case in BillingResponse, transformed inside `paddle_checkout`) — 6.2, 6.3, 6.4, 6.16.
- `billingProvider` (camelCase on the demo `useBillingConfig` hook output, since the demo backend re-shapes) — 6.11, 6.14, 6.16.

All names line up.

**4. Bite-size check:** every step is one of "edit a file" / "run a command" / "commit". The largest single edit (6.10's `ConfigurePaddle.tsx` rewrite) is unavoidable because we're refactoring three save handlers into one — and the entire rewrite is shown verbatim, so the engineer doesn't need to plan it.

**5. Missing pieces:** none identified. If the per-task executing agent finds that `s.provider` (the test helper in `initScenario.ts`) does not accept a `paddleConfig` argument yet, 6.5's note explicitly tells them to extend it. If the published `autumn-js` SDK ever adds `paddle_checkout` to its inbound schema, sub-tasks 6.12 + 6.16 can be simplified — but until then, the proxy is the correct solution.

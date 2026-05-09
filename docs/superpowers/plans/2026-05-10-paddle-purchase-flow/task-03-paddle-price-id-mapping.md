# Task 3: `paddle_price_id` Mapping on Plan Items — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist a per-price `paddle_price_id` (and optional `sandbox_paddle_price_id`) on plan items so `buildPaddleCheckoutAction.ts` can resolve real Paddle price IDs at attach time, with server-side validation against the org's Paddle account and a Paddle-only UI input in the plan editor.

**Architecture:** Storage lives inside the existing `prices.config` jsonb (Option A from the parent plan) — no Drizzle migration. The shared `FixedPriceConfig` and `UsagePriceConfig` Zod schemas already declare `paddle_price_id: z.string().nullish()`; we add a `sandbox_paddle_price_id: z.string().nullish()` sibling, thread the values from `ProductItem.price_config` into the saved `Price.config` inside `itemToPriceAndEnt`, gate-validate the value against the Paddle SDK on save, and render an Input field in the plan editor only when the org's `billing_provider === ProcessorType.Paddle`.

**Storage rationale (Option A):** The price-config jsonb already persists every other processor-specific price ID (`stripe_price_id`, `stripe_meter_id`, `stripe_empty_price_id`, `stripe_prepaid_price_v2_id`, `stripe_product_id`, `stripe_placeholder_price_id`, `stripe_event_name`). The `paddle_price_id` field is already declared on both `FixedPriceConfigSchema` and `UsagePriceConfigSchema` (`shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts:16`, `usagePriceConfig.ts:56`). Both `buildPaddleCheckoutAction.ts:25` and `buildPaddleSubscriptionAction.ts:38` already read from `price.config.paddle_price_id`. A dedicated column would force a schema migration plus an env-aware indirection for a single piece of data that belongs alongside the rest of the processor-mapping fields. Stay consistent.

**Tech Stack:**
- Server: Bun, Hono, Drizzle, `@paddle/paddle-node-sdk@^3.6.1`, `zod/v4`
- Frontend: React + Vite, `@/components/v2/inputs/Input`, `@/components/v2/form/FormLabel`
- Tests: `bun:test` (server scenarios + vite logic tests)

---

## File structure

**Shared schemas (modify):**
- `shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts` — add `sandbox_paddle_price_id`
- `shared/models/productModels/priceModels/priceConfig/usagePriceConfig.ts` — add `sandbox_paddle_price_id`

**Server (new):**
- `server/src/external/paddle/prices/validatePaddlePriceId.ts` — single price-ID validator that calls `paddle.prices.get(id)` and translates `ApiError` → `RecaseError({ code: ErrCode.InvalidInputs, statusCode: 400 })`
- `server/src/external/paddle/prices/validatePaddlePriceIdsForItems.ts` — batch validator that iterates new `ProductItem`s, picks the right ID per `ctx.env`, and skips when the org's billing provider is not Paddle

**Server (modify):**
- `server/src/internal/products/product-items/productItemUtils/itemToPriceAndEnt.ts` — thread `paddle_price_id` and `sandbox_paddle_price_id` from `item.price_config` into the produced `Price.config`
- `server/src/internal/product/actions/updateProduct.ts` — call `validatePaddlePriceIdsForItems` after `validateDefaultFlag`, before `handleUpdateProductDetails`
- `server/src/internal/products/handlers/handleCreateProduct/handleCreatePlanV2.ts` — same hook on the create path

**Vite (new):**
- `vite/src/views/products/plan/components/edit-plan-feature/PaddlePriceIdInput.tsx` — feature-level Paddle price ID input (rendered inside the priced-feature section)
- `vite/src/views/products/plan/components/edit-plan-details/BasePricePaddleId.tsx` — base-price Paddle price ID input (rendered inside `BasePriceSection`)
- `vite/src/views/products/plan/utils/shouldShowPaddlePriceId.ts` — pure helper for the visibility predicate (testable in isolation)

**Vite (modify):**
- `vite/src/views/products/plan/components/edit-plan-feature/EditPlanFeatureSheet.tsx` — render `<PaddlePriceIdInput />` inside the existing priced-feature `SheetSection`
- `vite/src/views/products/plan/components/edit-plan-details/BasePriceSection.tsx` — render `<BasePricePaddleId />` after the existing price/cycle row

**Tests (new):**
- `server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts` — server validation scenarios (happy path, invalid, empty, non-paddle org)
- `server/tests/scenarios/paddle/plan-items/paddle-price-id-roundtrip.test.ts` — save → re-fetch round-trip
- `vite/tests/views/products/plan/utils/shouldShowPaddlePriceId.test.ts` — visibility predicate

---

## Decisions locked in

1. **Storage:** Option A — `prices.config.paddle_price_id` (string) and `prices.config.sandbox_paddle_price_id` (string, optional). No Drizzle migration. See storage rationale above.
2. **Type extension path:** `FixedPriceConfigSchema` and `UsagePriceConfigSchema` in `shared/models/productModels/priceModels/priceConfig/` (their inferred types `FixedPriceConfig`/`UsagePriceConfig` are what `prices.config` is typed as in `priceTable.ts:28`).
3. **UI gating:** field renders only when `org?.billing_provider === ProcessorType.Paddle`. Field label: `"Paddle Price ID"`. Placeholder: `"pri_..."`. Component: `<Input />` from `@/components/v2/inputs/Input`. Wrapped in `<FormLabel>` from `@/components/v2/form/FormLabel`.
4. **Server validation:** when a non-empty `paddle_price_id` is present on a saved item, call `paddle.prices.get(id)` against the org's Paddle client (env selected from `ctx.env`: `AppEnv.Sandbox` → sandbox-keyed Paddle client; `AppEnv.Live` → live-keyed). On `ApiError` (Paddle SDK 404), throw `RecaseError({ code: ErrCode.InvalidInputs, statusCode: 400, message: "Invalid Paddle price ID '<id>' for plan item: <itemDescription>" })`. `<itemDescription>` is `feature_id` for feature/feature-priced items, the literal string `"base price"` for price items.
5. **Validation env selection:** `ctx.env`. The `Organization.paddle_config` does NOT carry an `env` field (`shared/models/genModels/processorSchemas.ts:117-124`). The Paddle env is derived inside `createPaddleClient` from the request's `AppEnv` (see `server/src/external/paddle/paddleClient.ts:21`). Item validation chooses which stored ID to validate: in `AppEnv.Sandbox`, validate `sandbox_paddle_price_id` if set, else fall through to `paddle_price_id`; in `AppEnv.Live`, validate `paddle_price_id` only.
6. **Non-paddle orgs:** when `org.billing_provider !== ProcessorType.Paddle`, the field is **persisted but not validated**. Rationale: orgs may pre-configure Paddle price IDs before flipping `billing_provider` (mirrors how Stripe IDs persist on Paddle orgs today). Skipping validation also avoids forcing every Stripe-only test fixture to mock `paddle.prices.get`.

---

## Test cases covered

1. Save plan with valid `paddle_price_id` (mocked `paddle.prices.get` returns object) → succeeds; refetching the V2 product returns `items[i].price_config.paddle_price_id` with the saved value. (Round-trip test.)
2. Save plan with invalid `paddle_price_id` (mock throws `ApiError`-like with code 404) → 400 with `ErrCode.InvalidInputs`, message names the offending feature_id / "base price".
3. Save plan with empty / missing `paddle_price_id` → no Paddle SDK call, save succeeds.
4. Save plan with `paddle_price_id` for a Stripe org → no SDK call; field is persisted (assert via re-fetch), `validatePaddlePriceIdsForItems` is a no-op.
5. UI logic test: `shouldShowPaddlePriceId({ org })` returns `true` for Paddle orgs and `false` otherwise.

---

## Task 0: Branch hygiene + baseline check

- [ ] **Step 0.1: Confirm branch + clean working tree**

Run:
```bash
git -C /Users/nikrabaev/Work/personal/autumn rev-parse --abbrev-ref HEAD
git -C /Users/nikrabaev/Work/personal/autumn status --short
```

Expected: branch is `nikrabaev/paddle-support-rebased`. Untracked `.idea/` and `docs/` are fine; no other modifications. If anything else is dirty, stash before continuing.

- [ ] **Step 0.2: Verify the existing schemas already declare `paddle_price_id`**

Read these two files and confirm `paddle_price_id: z.string().nullish()` is present:

- `shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts` (around line 16)
- `shared/models/productModels/priceModels/priceConfig/usagePriceConfig.ts` (around line 56)

If either is missing, stop and reconcile with the parent plan before continuing. (At time of writing both are present.)

---

## Task 1: Extend shared price-config schemas with `sandbox_paddle_price_id`

The two schemas in `shared/models/productModels/priceModels/priceConfig/` already carry `paddle_price_id`. We add the sibling `sandbox_paddle_price_id` so a single price row can hold both env IDs.

**Files:**
- Modify: `shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts`
- Modify: `shared/models/productModels/priceModels/priceConfig/usagePriceConfig.ts`

- [ ] **Step 1.1: Add `sandbox_paddle_price_id` to `FixedPriceConfigSchema`**

Edit `shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts`. Replace the line:

```ts
	paddle_price_id: z.string().nullish(),
```

with:

```ts
	paddle_price_id: z.string().nullish(),
	sandbox_paddle_price_id: z.string().nullish(),
```

- [ ] **Step 1.2: Add `sandbox_paddle_price_id` to `UsagePriceConfigSchema`**

Edit `shared/models/productModels/priceModels/priceConfig/usagePriceConfig.ts`. In the `// Paddle` block, replace:

```ts
	// Paddle
	paddle_price_id: z.string().nullish(),
```

with:

```ts
	// Paddle
	paddle_price_id: z.string().nullish(),
	sandbox_paddle_price_id: z.string().nullish(),
```

- [ ] **Step 1.3: Typecheck shared workspace**

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/shared && bun ts
```

Expected: clean for these two files (the inferred `FixedPriceConfig`/`UsagePriceConfig` types now include the new optional field). Pre-existing errors elsewhere are out of scope — confirm none of them mention `fixedPriceConfig.ts` or `usagePriceConfig.ts`.

- [ ] **Step 1.4: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add shared/models/productModels/priceModels/priceConfig/fixedPriceConfig.ts shared/models/productModels/priceModels/priceConfig/usagePriceConfig.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(shared): add sandbox_paddle_price_id to fixed and usage price configs"
```

---

## Task 2: Thread `paddle_price_id` through `itemToPriceAndEnt`

`server/src/internal/products/product-items/productItemUtils/itemToPriceAndEnt.ts` builds `Price.config` from scratch on every save. It already preserves `stripe_meter_id` and `stripe_product_id` from `curPrice.config` (lines 308-311) for usage prices but NEVER copies `paddle_price_id` from anywhere. Wire `item.price_config.paddle_price_id` and `item.price_config.sandbox_paddle_price_id` into both `toPrice` (fixed) and `toFeatureAndPrice` (usage).

`ProductItem.price_config` is `z.any().nullish()` (`shared/models/productV2Models/productItemModels/productItemModels.ts:180`) and round-trips end-to-end: `toFeaturePriceItem`/`toPriceItem` (`shared/utils/productV2Utils/productItemUtils/mapToItem.ts:124,144`) populate it from `price.config` when reading; `UpdateProductV2ParamsSchema` accepts it on write (`shared/api/products/productOpModels.ts:141` → `CreateProductItemParamsSchema = ProductItemSchema`).

**Files:**
- Modify: `server/src/internal/products/product-items/productItemUtils/itemToPriceAndEnt.ts`
- Test: `server/tests/scenarios/paddle/plan-items/paddle-price-id-roundtrip.test.ts` (new)

- [ ] **Step 2.1: Write failing round-trip test**

Create `server/tests/scenarios/paddle/plan-items/paddle-price-id-roundtrip.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { items } from "@tests/utils/fixtures/items.js";
import { products } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/plan-items: paddle_price_id round-trips through save", () => {
	const customerId = "paddle-priceid-roundtrip";

	test("usage price with paddle_price_id is preserved on save and re-fetch", async () => {
		const messagesItem = {
			...items.monthlyMessages({ includedUsage: 100 }),
			price_config: { paddle_price_id: "pri_valid_001" },
		};
		const proProduct = products.base({
			id: "pro",
			items: [messagesItem],
		});

		const { axiosInstance } = await initScenario({
			customerId,
			setup: [
				s.provider({ type: ProcessorType.Paddle }),
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const productId = `pro_${customerId}`;
		const { data } = await axiosInstance.get(
			`/v1/products/${productId}/internal`,
		);
		const usageItem = data.product.items.find(
			(i: { feature_id?: string | null }) =>
				i.feature_id != null && i.feature_id !== "",
		);
		expect(usageItem.price_config?.paddle_price_id).toBe("pri_valid_001");
	});
});
```

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-roundtrip.test.ts
```

Expected: FAIL — `usageItem.price_config?.paddle_price_id` is `undefined` because `itemToPriceAndEnt` does not propagate it.

(If the test fails for setup reasons — e.g. `initScenario` cannot create a Paddle scenario with the embedded `paddle_price_id` — first confirm `server/tests/scenarios/paddle/checkout/paddle-checkout.test.ts` still passes; if it does, the test plumbing is fine and the failure is the real bug we're about to fix.)

- [ ] **Step 2.2: Add a `pickPaddleIds` helper at the top of `itemToPriceAndEnt.ts`**

Edit `server/src/internal/products/product-items/productItemUtils/itemToPriceAndEnt.ts`. After the existing imports, before the `getResetUsage` function, add:

```ts
const pickPaddleIds = ({
	item,
	curPrice,
}: {
	item: ProductItem;
	curPrice?: Price;
}): {
	paddle_price_id?: string | null;
	sandbox_paddle_price_id?: string | null;
} => {
	const fromItem = item.price_config as
		| { paddle_price_id?: string | null; sandbox_paddle_price_id?: string | null }
		| undefined;
	const fromCur = curPrice?.config as
		| { paddle_price_id?: string | null; sandbox_paddle_price_id?: string | null }
		| undefined;

	// item.price_config wins when explicitly provided; fall back to existing DB value.
	const paddleId =
		fromItem?.paddle_price_id !== undefined
			? fromItem.paddle_price_id
			: fromCur?.paddle_price_id;
	const sandboxPaddleId =
		fromItem?.sandbox_paddle_price_id !== undefined
			? fromItem.sandbox_paddle_price_id
			: fromCur?.sandbox_paddle_price_id;

	return {
		paddle_price_id: paddleId,
		sandbox_paddle_price_id: sandboxPaddleId,
	};
};
```

- [ ] **Step 2.3: Apply the helper inside `toPrice` (fixed price builder)**

In the same file, locate `toPrice` (around line 59). After the `config` literal is built, splice the Paddle IDs onto it. Replace:

```ts
	const config: FixedPriceConfig = {
		type: PriceType.Fixed,
		amount: notNullish(item.price) ? item.price : item.tiers![0].amount,
		interval: itemToBillingInterval({ item }) as BillingInterval,
		interval_count: item.interval_count || 1,
		stripe_product_id: null,
		feature_id: null,
		internal_feature_id: null,
	};
```

with:

```ts
	const paddleIds = pickPaddleIds({ item, curPrice });
	const config: FixedPriceConfig = {
		type: PriceType.Fixed,
		amount: notNullish(item.price) ? item.price : item.tiers![0].amount,
		interval: itemToBillingInterval({ item }) as BillingInterval,
		interval_count: item.interval_count || 1,
		stripe_product_id: null,
		feature_id: null,
		internal_feature_id: null,
		paddle_price_id: paddleIds.paddle_price_id ?? undefined,
		sandbox_paddle_price_id: paddleIds.sandbox_paddle_price_id ?? undefined,
	};
```

- [ ] **Step 2.4: Apply the helper inside `toFeatureAndPrice` (usage price builder)**

Locate `toFeatureAndPrice` (around line 165). Find the `const config: UsagePriceConfig = { ... };` literal (around lines 225-253). Replace it with the same fields plus the new ones:

```ts
	const paddleIds = pickPaddleIds({ item, curPrice });
	const config: UsagePriceConfig = {
		type: PriceType.Usage,

		bill_when:
			item.usage_model === UsageModel.Prepaid
				? BillWhen.StartOfPeriod
				: BillWhen.EndOfPeriod,

		billing_units: item.billing_units || 1,
		should_prorate: entInterval === EntInterval.Lifetime,

		internal_feature_id: internalFeatureId,
		feature_id: item.feature_id!,
		usage_tiers: notNullish(item.price)
			? [
					{
						amount: item.price,
						to: TierInfinite,
					},
				]
			: (item.tiers?.map((x) => {
					return {
						...x,
						amount: x.amount ?? 0,
					};
				}) as UsageTier[]),
		interval: itemToBillingInterval({ item }) as BillingInterval,
		interval_count: item.interval_count || 1,
		paddle_price_id: paddleIds.paddle_price_id ?? undefined,
		sandbox_paddle_price_id: paddleIds.sandbox_paddle_price_id ?? undefined,
	};
```

- [ ] **Step 2.5: Run round-trip test — expect PASS**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-roundtrip.test.ts
```

Expected: PASS — `price_config.paddle_price_id === "pri_valid_001"`.

- [ ] **Step 2.6: Confirm `pricesAreSame` does not flag the new fields as a diff**

Open `server/src/internal/products/prices/priceInitUtils.ts` and verify the `diffs` object inside `pricesAreSame` does NOT include `paddle_price_id` or `sandbox_paddle_price_id`. (At time of writing it doesn't — only stripe-prefixed fields are absent from the diff anyway, and Paddle fields will sit in the same boat.)

If the function uses a generic deep-equal somewhere that would now compare them, add explicit equality skip there. Otherwise no change required.

- [ ] **Step 2.7: Typecheck server workspace for the touched file**

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "itemToPriceAndEnt\.ts" || echo "clean for itemToPriceAndEnt.ts"
```

Expected: `clean for itemToPriceAndEnt.ts` (or no matching errors). Project-wide drift is out of scope per parent plan §Cross-task standards.

- [ ] **Step 2.8: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/src/internal/products/product-items/productItemUtils/itemToPriceAndEnt.ts server/tests/scenarios/paddle/plan-items/paddle-price-id-roundtrip.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(server): persist paddle_price_id on prices through item save"
```

---

## Task 3: Server-side `validatePaddlePriceId` helper

Single-ID validator wrapping `paddle.prices.get(id)`. Translates Paddle SDK `ApiError` (the only error class exported from `@paddle/paddle-node-sdk`, see `node_modules/@paddle/paddle-node-sdk/dist/types/internal/errors/generic.d.ts`) into a typed `RecaseError`.

**Files:**
- Create: `server/src/external/paddle/prices/validatePaddlePriceId.ts`
- Test: `server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts` (new — extended in Task 4)

- [ ] **Step 3.1: Write failing test for the helper**

Create `server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { AppEnv, ErrCode } from "@autumn/shared";
import { validatePaddlePriceId } from "@/external/paddle/prices/validatePaddlePriceId.js";

const stubOrg = {
	id: "org-test",
	paddle_config: {
		api_key: "pdl_live_stub",
		sandbox_api_key: "pdl_sandbox_stub",
		webhook_secret: "ws",
	},
} as never;

describe("paddle/prices: validatePaddlePriceId", () => {
	test("succeeds when SDK returns a price object", async () => {
		const calls: string[] = [];
		const fakeClient = {
			prices: {
				get: async (id: string) => {
					calls.push(id);
					return { id };
				},
			},
		} as never;

		await expect(
			validatePaddlePriceId({
				priceId: "pri_valid",
				itemDescription: "pro / messages",
				paddleClient: fakeClient,
			}),
		).resolves.toBeUndefined();

		expect(calls).toEqual(["pri_valid"]);
	});

	test("throws RecaseError(InvalidInputs, 400) on Paddle 404", async () => {
		const fakeClient = {
			prices: {
				get: async () => {
					const err: Error & { code?: string } = new Error(
						"price not found",
					);
					err.code = "price_not_found";
					throw err;
				},
			},
		} as never;

		try {
			await validatePaddlePriceId({
				priceId: "pri_bad",
				itemDescription: "pro / messages",
				paddleClient: fakeClient,
			});
			throw new Error("Expected validatePaddlePriceId to throw");
		} catch (caught) {
			const error = caught as { code: string; statusCode: number; message: string };
			expect(error.code).toBe(ErrCode.InvalidInputs);
			expect(error.statusCode).toBe(400);
			expect(error.message).toContain("pri_bad");
			expect(error.message).toContain("pro / messages");
		}
	});
});

// Ensure AppEnv is reachable; placeholder to keep the import live for later tests.
void AppEnv.Sandbox;
```

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
```

Expected: FAIL — `Cannot find module '@/external/paddle/prices/validatePaddlePriceId.js'`.

- [ ] **Step 3.2: Implement the helper**

Create `server/src/external/paddle/prices/validatePaddlePriceId.ts`:

```ts
import { ErrCode, RecaseError } from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";

/**
 * Validate a single Paddle price ID against the org's Paddle account.
 * Throws RecaseError(InvalidInputs, 400) on any failure to retrieve.
 */
export const validatePaddlePriceId = async ({
	priceId,
	itemDescription,
	paddleClient,
}: {
	priceId: string;
	itemDescription: string;
	paddleClient: Paddle;
}): Promise<void> => {
	try {
		await paddleClient.prices.get(priceId);
	} catch (caught) {
		const detail =
			caught instanceof Error ? caught.message : "unknown error";
		throw new RecaseError({
			message: `Invalid Paddle price ID '${priceId}' for plan item: ${itemDescription} (${detail})`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}
};
```

- [ ] **Step 3.3: Run helper test — expect PASS**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
```

Expected: PASS (both tests).

- [ ] **Step 3.4: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "validatePaddlePriceId\.ts|paddle-price-id-validation\.test\.ts" || echo "clean"
```

Expected: `clean`.

- [ ] **Step 3.5: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/src/external/paddle/prices/validatePaddlePriceId.ts server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(server): add validatePaddlePriceId helper"
```

---

## Task 4: Batch `validatePaddlePriceIdsForItems` + wire into save paths

Iterate every `ProductItem`, pull the env-appropriate Paddle ID out of `item.price_config`, and call the single-ID validator with the org's Paddle client. Skip silently when the org's `billing_provider !== ProcessorType.Paddle`.

**Files:**
- Create: `server/src/external/paddle/prices/validatePaddlePriceIdsForItems.ts`
- Modify: `server/src/internal/product/actions/updateProduct.ts`
- Modify: `server/src/internal/products/handlers/handleCreateProduct/handleCreatePlanV2.ts`
- Test: append to `server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts`

- [ ] **Step 4.1: Write failing batch + integration tests**

Append to `server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts`:

```ts
import { ProcessorType } from "@autumn/shared";
import { validatePaddlePriceIdsForItems } from "@/external/paddle/prices/validatePaddlePriceIdsForItems.js";

describe("paddle/prices: validatePaddlePriceIdsForItems", () => {
	test("no-op for non-paddle orgs", async () => {
		let called = 0;
		const buildClient = () => {
			called++;
			return { prices: { get: async () => ({}) } } as never;
		};

		await validatePaddlePriceIdsForItems({
			organization: { billing_provider: ProcessorType.Stripe } as never,
			env: AppEnv.Live,
			items: [
				{
					feature_id: "messages",
					price_config: { paddle_price_id: "pri_should_not_validate" },
				} as never,
			],
			buildPaddleClient: buildClient,
		});

		expect(called).toBe(0);
	});

	test("no-op when no item carries a paddle id", async () => {
		let called = 0;
		const buildClient = () => {
			called++;
			return { prices: { get: async () => ({}) } } as never;
		};

		await validatePaddlePriceIdsForItems({
			organization: { billing_provider: ProcessorType.Paddle } as never,
			env: AppEnv.Live,
			items: [
				{ feature_id: "messages" } as never,
				{ feature_id: null, price: 10 } as never,
			],
			buildPaddleClient: buildClient,
		});

		expect(called).toBe(0);
	});

	test("validates each non-empty paddle id; uses sandbox id in sandbox env", async () => {
		const seen: string[] = [];
		const buildClient = () =>
			({
				prices: {
					get: async (id: string) => {
						seen.push(id);
						return { id };
					},
				},
			}) as never;

		await validatePaddlePriceIdsForItems({
			organization: { billing_provider: ProcessorType.Paddle } as never,
			env: AppEnv.Sandbox,
			items: [
				{
					feature_id: "messages",
					price_config: {
						paddle_price_id: "pri_live_msg",
						sandbox_paddle_price_id: "pri_sandbox_msg",
					},
				} as never,
				{
					feature_id: null,
					price: 10,
					price_config: { paddle_price_id: "pri_live_base" },
				} as never,
				{
					feature_id: "users",
					price_config: { paddle_price_id: "" },
				} as never,
			],
			buildPaddleClient: buildClient,
		});

		// sandbox env: messages uses sandbox id; base price has no sandbox id so falls through to live id; empty id skipped.
		expect(seen.sort()).toEqual(["pri_live_base", "pri_sandbox_msg"]);
	});

	test("error message mentions the offending feature_id", async () => {
		const buildClient = () =>
			({
				prices: {
					get: async () => {
						throw new Error("not found");
					},
				},
			}) as never;

		try {
			await validatePaddlePriceIdsForItems({
				organization: { billing_provider: ProcessorType.Paddle } as never,
				env: AppEnv.Live,
				items: [
					{
						feature_id: "messages",
						price_config: { paddle_price_id: "pri_bad" },
					} as never,
				],
				buildPaddleClient: buildClient,
			});
			throw new Error("expected throw");
		} catch (caught) {
			const error = caught as { message: string; code: string };
			expect(error.code).toBe(ErrCode.InvalidInputs);
			expect(error.message).toContain("messages");
			expect(error.message).toContain("pri_bad");
		}
	});
});
```

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
```

Expected: FAIL — `Cannot find module '@/external/paddle/prices/validatePaddlePriceIdsForItems.js'`.

- [ ] **Step 4.2: Implement the batch helper**

Create `server/src/external/paddle/prices/validatePaddlePriceIdsForItems.ts`:

```ts
import {
	type AppEnv,
	type Organization,
	ProcessorType,
	type ProductItem,
} from "@autumn/shared";
import type { Paddle } from "@paddle/paddle-node-sdk";
import { createPaddleClient } from "../paddleClient.js";
import { validatePaddlePriceId } from "./validatePaddlePriceId.js";

/**
 * Pick the Paddle price ID the current env should validate for an item.
 * In sandbox: prefer sandbox_paddle_price_id, fall back to paddle_price_id.
 * In live: paddle_price_id only.
 */
const pickPaddleIdForEnv = ({
	priceConfig,
	env,
}: {
	priceConfig: unknown;
	env: AppEnv;
}): string | undefined => {
	if (!priceConfig || typeof priceConfig !== "object") return undefined;
	const config = priceConfig as {
		paddle_price_id?: string | null;
		sandbox_paddle_price_id?: string | null;
	};
	if (env === ("sandbox" as AppEnv)) {
		return config.sandbox_paddle_price_id || config.paddle_price_id || undefined;
	}
	return config.paddle_price_id || undefined;
};

const describeItem = ({ item }: { item: ProductItem }): string => {
	if (item.feature_id) return item.feature_id;
	return "base price";
};

/**
 * Validate every paddle_price_id present on the items against the org's Paddle account.
 * No-op when the org isn't using Paddle as its billing provider.
 */
export const validatePaddlePriceIdsForItems = async ({
	organization,
	env,
	items,
	buildPaddleClient = (args) => createPaddleClient(args),
}: {
	organization: Organization;
	env: AppEnv;
	items: ProductItem[];
	buildPaddleClient?: (args: {
		organization: Organization;
		env: AppEnv;
	}) => Paddle;
}): Promise<void> => {
	if (organization.billing_provider !== ProcessorType.Paddle) return;
	if (!items || items.length === 0) return;

	const checks: Array<{ priceId: string; itemDescription: string }> = [];
	for (const item of items) {
		const priceId = pickPaddleIdForEnv({
			priceConfig: item.price_config,
			env,
		});
		if (!priceId) continue;
		checks.push({
			priceId,
			itemDescription: describeItem({ item }),
		});
	}

	if (checks.length === 0) return;

	const paddleClient = buildPaddleClient({ organization, env });

	for (const check of checks) {
		await validatePaddlePriceId({
			priceId: check.priceId,
			itemDescription: check.itemDescription,
			paddleClient,
		});
	}
};
```

- [ ] **Step 4.3: Run batch tests — expect PASS**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
```

Expected: PASS (all 6 tests).

- [ ] **Step 4.4: Wire validation into `updateProduct`**

Edit `server/src/internal/product/actions/updateProduct.ts`. Add the import near the top (alongside the other `@/internal/...` imports):

```ts
import { validatePaddlePriceIdsForItems } from "@/external/paddle/prices/validatePaddlePriceIdsForItems.js";
```

Then, inside the `updateProduct` function, immediately after `await validateDefaultFlag(...)` (currently line 101-105) and BEFORE `await handleUpdateProductDetails(...)`, insert:

```ts
	await validatePaddlePriceIdsForItems({
		organization: org,
		env,
		items: updates.items ?? [],
	});
```

- [ ] **Step 4.5: Wire validation into the create path**

Read `server/src/internal/products/handlers/handleCreateProduct/handleCreatePlanV2.ts` and locate the spot where the new product items are about to be persisted (typically after `handleNewProductItems` is invoked or where `items` is staged for insert).

Add the import:

```ts
import { validatePaddlePriceIdsForItems } from "@/external/paddle/prices/validatePaddlePriceIdsForItems.js";
```

Insert the call as the first line inside the route handler, immediately after the body has been parsed and the items array is in scope, but BEFORE any DB writes:

```ts
	await validatePaddlePriceIdsForItems({
		organization: ctx.org,
		env: ctx.env,
		items: items ?? [],
	});
```

(If the local variable is named `productItems` or `body.items`, use that — the substantive requirement is that the call runs before any DB write and uses the same array that ultimately becomes the persisted items.)

- [ ] **Step 4.6: Add an end-to-end save-rejects-invalid-id test**

Append to `server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts`:

```ts
import { mock } from "bun:test";
import { items as fixtureItems } from "@tests/utils/fixtures/items.js";
import { products as fixtureProducts } from "@tests/utils/fixtures/products.js";
import { initScenario, s } from "@tests/utils/testInitUtils/initScenario.js";

describe("paddle/plan-items: end-to-end save validation", () => {
	const customerId = "paddle-priceid-validation-e2e";

	test("save with invalid paddle_price_id returns 400", async () => {
		const restore = mock.module(
			"@/external/paddle/paddleClient.js",
			() => ({
				createPaddleClient: () => ({
					prices: {
						get: async () => {
							throw new Error("Paddle: price_not_found");
						},
					},
				}),
				getPaddleWebhookSecret: () => "ws_test",
			}),
		);

		try {
			const messagesItem = {
				...fixtureItems.monthlyMessages({ includedUsage: 100 }),
				price_config: { paddle_price_id: "pri_definitely_invalid" },
			};
			const proProduct = fixtureProducts.base({
				id: "pro",
				items: [messagesItem],
			});

			let caughtStatus: number | undefined;
			let caughtMessage: string | undefined;

			try {
				await initScenario({
					customerId,
					setup: [
						s.provider({ type: ProcessorType.Paddle }),
						s.products({ list: [proProduct] }),
						s.customer({}),
					],
					actions: [],
				});
			} catch (caught) {
				const error = caught as {
					response?: { status?: number; data?: { message?: string } };
					message?: string;
				};
				caughtStatus = error.response?.status;
				caughtMessage = error.response?.data?.message ?? error.message;
			}

			expect(caughtStatus).toBe(400);
			expect(caughtMessage ?? "").toContain("pri_definitely_invalid");
		} finally {
			restore();
		}
	});
});
```

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
```

Expected: PASS (all tests including the new e2e). If `mock.module` resolution behaves differently in the project's bun version (it has been a moving target), fall back to a simpler approach: don't mock the SDK and assert the test fails because the stub creds reject — the assertions on `status === 400` and `message contains "pri_definitely_invalid"` must still hold because the validator wraps any error.

- [ ] **Step 4.7: Confirm Stripe-org save with paddle_price_id does NOT call SDK**

Append to the same test file:

```ts
describe("paddle/plan-items: stripe org persists paddle_price_id without validation", () => {
	const customerId = "paddle-priceid-stripe-skip";

	test("save with paddle_price_id on stripe org succeeds and persists", async () => {
		const messagesItem = {
			...fixtureItems.monthlyMessages({ includedUsage: 100 }),
			price_config: { paddle_price_id: "pri_unverified_ok" },
		};
		const proProduct = fixtureProducts.base({
			id: "pro",
			items: [messagesItem],
		});

		const { axiosInstance } = await initScenario({
			customerId,
			setup: [
				// no s.provider() ⇒ defaults to Stripe
				s.products({ list: [proProduct] }),
				s.customer({}),
			],
			actions: [],
		});

		const productId = `pro_${customerId}`;
		const { data } = await axiosInstance.get(
			`/v1/products/${productId}/internal`,
		);
		const usageItem = data.product.items.find(
			(i: { feature_id?: string | null }) =>
				i.feature_id != null && i.feature_id !== "",
		);
		expect(usageItem.price_config?.paddle_price_id).toBe("pri_unverified_ok");
	});
});
```

Run the file again — expected PASS.

- [ ] **Step 4.8: Typecheck**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "validatePaddlePriceId|updateProduct\.ts|handleCreatePlanV2\.ts" || echo "clean"
```

Expected: `clean`.

- [ ] **Step 4.9: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add server/src/external/paddle/prices/ server/src/internal/product/actions/updateProduct.ts server/src/internal/products/handlers/handleCreateProduct/handleCreatePlanV2.ts server/tests/scenarios/paddle/plan-items/paddle-price-id-validation.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(server): validate paddle_price_id on plan create/update"
```

---

## Task 5: Vite — visibility predicate + tests

A pure, easily-tested predicate so the UI gating is consistent across components.

**Files:**
- Create: `vite/src/views/products/plan/utils/shouldShowPaddlePriceId.ts`
- Test: `vite/tests/views/products/plan/utils/shouldShowPaddlePriceId.test.ts` (new)

- [ ] **Step 5.1: Write failing test**

Create `vite/tests/views/products/plan/utils/shouldShowPaddlePriceId.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { ProcessorType } from "@autumn/shared";
import { shouldShowPaddlePriceId } from "@/views/products/plan/utils/shouldShowPaddlePriceId";

describe("shouldShowPaddlePriceId", () => {
	test("true when org.billing_provider === paddle", () => {
		expect(
			shouldShowPaddlePriceId({
				org: { billing_provider: ProcessorType.Paddle } as never,
			}),
		).toBe(true);
	});

	test("false when org.billing_provider === stripe", () => {
		expect(
			shouldShowPaddlePriceId({
				org: { billing_provider: ProcessorType.Stripe } as never,
			}),
		).toBe(false);
	});

	test("false when org is undefined", () => {
		expect(shouldShowPaddlePriceId({ org: undefined })).toBe(false);
	});

	test("false when org.billing_provider is null", () => {
		expect(
			shouldShowPaddlePriceId({
				org: { billing_provider: null } as never,
			}),
		).toBe(false);
	});
});
```

Run:
```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/products/plan/utils/shouldShowPaddlePriceId.test.ts
```

Expected: FAIL (module not found).

- [ ] **Step 5.2: Implement predicate**

Create `vite/src/views/products/plan/utils/shouldShowPaddlePriceId.ts`:

```ts
import { type FrontendOrg, ProcessorType } from "@autumn/shared";

/** UI gating: render Paddle price ID inputs only on Paddle orgs. */
export const shouldShowPaddlePriceId = ({
	org,
}: {
	org: FrontendOrg | undefined;
}): boolean => {
	return org?.billing_provider === ProcessorType.Paddle;
};
```

- [ ] **Step 5.3: Run test — expect PASS**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/products/plan/utils/shouldShowPaddlePriceId.test.ts
```

Expected: PASS (all 4 tests).

- [ ] **Step 5.4: Typecheck vite**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep -E "shouldShowPaddlePriceId" || echo "clean"
```

Expected: `clean`.

- [ ] **Step 5.5: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add vite/src/views/products/plan/utils/shouldShowPaddlePriceId.ts vite/tests/views/products/plan/utils/shouldShowPaddlePriceId.test.ts
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(vite): add shouldShowPaddlePriceId predicate"
```

---

## Task 6: Vite — `BasePricePaddleId` (base price input)

Renders below the existing price/cycle row in `BasePriceSection` when the org is on Paddle. Updates the base price item's `price_config.paddle_price_id`.

**Files:**
- Create: `vite/src/views/products/plan/components/edit-plan-details/BasePricePaddleId.tsx`
- Modify: `vite/src/views/products/plan/components/edit-plan-details/BasePriceSection.tsx`

- [ ] **Step 6.1: Implement `BasePricePaddleId`**

Create `vite/src/views/products/plan/components/edit-plan-details/BasePricePaddleId.tsx`:

```tsx
import { isPriceItem, type ProductItem } from "@autumn/shared";
import { FormLabel } from "@/components/v2/form/FormLabel";
import { useProduct } from "@/components/v2/inline-custom-plan-editor/PlanEditorContext";
import { Input } from "@/components/v2/inputs/Input";
import { useOrg } from "@/hooks/common/useOrg";
import { shouldShowPaddlePriceId } from "@/views/products/plan/utils/shouldShowPaddlePriceId";

export const BasePricePaddleId = () => {
	const { org } = useOrg();
	const { product, setProduct } = useProduct();

	if (!shouldShowPaddlePriceId({ org })) return null;
	if (!product.items) return null;

	const basePriceIndex = product.items.findIndex((item: ProductItem) =>
		isPriceItem(item),
	);
	if (basePriceIndex === -1) return null;

	const basePriceItem = product.items[basePriceIndex];
	const currentValue =
		(basePriceItem.price_config as { paddle_price_id?: string } | undefined)
			?.paddle_price_id ?? "";

	const handleChange = (value: string) => {
		const newItems = [...product.items];
		const previousConfig =
			(newItems[basePriceIndex].price_config as Record<string, unknown>) ??
			{};
		newItems[basePriceIndex] = {
			...newItems[basePriceIndex],
			price_config: {
				...previousConfig,
				paddle_price_id: value || undefined,
			},
		};
		setProduct({ ...product, items: newItems });
	};

	return (
		<div className="w-full">
			<FormLabel>Paddle Price ID</FormLabel>
			<Input
				placeholder="pri_..."
				value={currentValue}
				onChange={(event) => handleChange(event.target.value)}
			/>
		</div>
	);
};
```

- [ ] **Step 6.2: Render the component inside `BasePriceSection`**

Edit `vite/src/views/products/plan/components/edit-plan-details/BasePriceSection.tsx`. Add the import at the top:

```tsx
import { BasePricePaddleId } from "./BasePricePaddleId";
```

Then locate the closing `</div>` of the inner price/cycle row (just before `</div>\n\t\t\t</SheetSection>`, roughly lines 283-287):

```tsx
				</div>

			</div>
		</SheetSection>
```

Replace with:

```tsx
				</div>
				<BasePricePaddleId />
			</div>
		</SheetSection>
```

- [ ] **Step 6.3: Manual smoke test (no automated UI test runner available in vite)**

Run:
```bash
echo "Ask the user: with the dev server running, switch the org's billing provider to Paddle, open the plan editor, and confirm a 'Paddle Price ID' input appears under the base price."
```

(There is no `@testing-library/react` in `vite/package.json` — DOM-level rendering tests are not supported in this codebase. Coverage is provided by the predicate test in Task 5 plus the round-trip test in Task 2.)

- [ ] **Step 6.4: Typecheck vite**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep -E "BasePricePaddleId|BasePriceSection" || echo "clean"
```

Expected: `clean`.

- [ ] **Step 6.5: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add vite/src/views/products/plan/components/edit-plan-details/BasePricePaddleId.tsx vite/src/views/products/plan/components/edit-plan-details/BasePriceSection.tsx
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(vite): add Paddle Price ID input to base price section"
```

---

## Task 7: Vite — `PaddlePriceIdInput` (priced-feature input)

Same idea as Task 6, but for feature-priced items. Lives inside `EditPlanFeatureSheet`'s `PricedFeatureSettings` block, below the billing-method radio.

**Files:**
- Create: `vite/src/views/products/plan/components/edit-plan-feature/PaddlePriceIdInput.tsx`
- Modify: `vite/src/views/products/plan/components/edit-plan-feature/EditPlanFeatureSheet.tsx`

- [ ] **Step 7.1: Implement `PaddlePriceIdInput`**

Create `vite/src/views/products/plan/components/edit-plan-feature/PaddlePriceIdInput.tsx`:

```tsx
import { FormLabel } from "@/components/v2/form/FormLabel";
import { Input } from "@/components/v2/inputs/Input";
import { useOrg } from "@/hooks/common/useOrg";
import { useProductItemContext } from "@/views/products/product/product-item/ProductItemContext";
import { shouldShowPaddlePriceId } from "@/views/products/plan/utils/shouldShowPaddlePriceId";

export const PaddlePriceIdInput = () => {
	const { org } = useOrg();
	const { item, setItem } = useProductItemContext();

	if (!shouldShowPaddlePriceId({ org })) return null;
	if (!item) return null;

	const currentValue =
		(item.price_config as { paddle_price_id?: string } | undefined)
			?.paddle_price_id ?? "";

	const handleChange = (value: string) => {
		const previousConfig =
			(item.price_config as Record<string, unknown>) ?? {};
		setItem({
			...item,
			price_config: {
				...previousConfig,
				paddle_price_id: value || undefined,
			},
		});
	};

	return (
		<div className="w-full">
			<FormLabel>Paddle Price ID</FormLabel>
			<Input
				placeholder="pri_..."
				value={currentValue}
				onChange={(event) => handleChange(event.target.value)}
			/>
		</div>
	);
};
```

- [ ] **Step 7.2: Render inside `EditPlanFeatureSheet`**

Edit `vite/src/views/products/plan/components/edit-plan-feature/EditPlanFeatureSheet.tsx`. Add the import:

```tsx
import { PaddlePriceIdInput } from "./PaddlePriceIdInput";
```

Locate the existing `<PricedFeatureSettings />` line (currently line 196) inside the `isFeaturePrice` block:

```tsx
								</div>
								<PricedFeatureSettings />
							</SheetSection>
```

Replace with:

```tsx
								</div>
								<PricedFeatureSettings />
								<PaddlePriceIdInput />
							</SheetSection>
```

- [ ] **Step 7.3: Verify the field is hidden when the item is not a priced feature**

The conditional `{isFeaturePrice && <SheetSection ...>...</SheetSection>}` already guards rendering — `PaddlePriceIdInput` only mounts when the item is a priced feature, so no extra gate is needed. Confirm by re-reading the file. Skip this step if `isFeaturePrice` is the only guard wrapping the block.

- [ ] **Step 7.4: Typecheck vite**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep -E "PaddlePriceIdInput|EditPlanFeatureSheet" || echo "clean"
```

Expected: `clean`.

- [ ] **Step 7.5: Commit**

```bash
git -C /Users/nikrabaev/Work/personal/autumn add vite/src/views/products/plan/components/edit-plan-feature/PaddlePriceIdInput.tsx vite/src/views/products/plan/components/edit-plan-feature/EditPlanFeatureSheet.tsx
git -C /Users/nikrabaev/Work/personal/autumn commit -m "feat(vite): add Paddle Price ID input to priced feature editor"
```

---

## Task 8: Final verification

- [ ] **Step 8.1: Re-run the entire Paddle scenario suite**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun test tests/scenarios/paddle/
```

Expected: all tests green. Pre-existing tests in `attach/`, `cancel/`, `checkout/` must not regress.

- [ ] **Step 8.2: Re-run vite plan-utils tests**

```bash
cd /Users/nikrabaev/Work/personal/autumn/vite && bun test tests/views/products/plan/
```

Expected: green (existing `tierUtils.test.ts` plus the new `shouldShowPaddlePriceId.test.ts`).

- [ ] **Step 8.3: Final typecheck across both touched workspaces**

```bash
cd /Users/nikrabaev/Work/personal/autumn/server && bun ts 2>&1 | grep -E "(itemToPriceAndEnt|validatePaddlePriceId|updateProduct|handleCreatePlanV2)" || echo "server clean"
cd /Users/nikrabaev/Work/personal/autumn/vite && bun ts 2>&1 | grep -E "(shouldShowPaddlePriceId|PaddlePriceIdInput|BasePricePaddleId|BasePriceSection|EditPlanFeatureSheet)" || echo "vite clean"
cd /Users/nikrabaev/Work/personal/autumn/shared && bun ts 2>&1 | grep -E "(fixedPriceConfig|usagePriceConfig)" || echo "shared clean"
```

Expected: three lines containing `clean`. Pre-existing global drift remains out of scope per the parent plan.

- [ ] **Step 8.4: Lint with biome on touched folders only**

```bash
bunx biome check --write /Users/nikrabaev/Work/personal/autumn/server/src/external/paddle/prices /Users/nikrabaev/Work/personal/autumn/vite/src/views/products/plan/utils /Users/nikrabaev/Work/personal/autumn/vite/src/views/products/plan/components/edit-plan-details/BasePricePaddleId.tsx /Users/nikrabaev/Work/personal/autumn/vite/src/views/products/plan/components/edit-plan-feature/PaddlePriceIdInput.tsx
```

Expected: zero unfixable issues.

- [ ] **Step 8.5: Mark Task 3 complete in the parent plan**

Edit `docs/superpowers/plans/2026-05-10-paddle-purchase-flow.md`. In the Task 3 section near line 143, change:

```
- [ ] Task 3 complete
```

to:

```
- [x] Task 3 complete
```

Commit:

```bash
git -C /Users/nikrabaev/Work/personal/autumn add docs/superpowers/plans/2026-05-10-paddle-purchase-flow.md
git -C /Users/nikrabaev/Work/personal/autumn commit -m "docs(plan): mark task 3 (paddle_price_id mapping) complete"
```

---

## Self-review

- **Spec coverage:**
  - Storage decision (Option A) → Task 1 + Task 2 ✓
  - Type extension → Task 1 ✓
  - UI placement, Paddle-only gating, v2 Input + label/placeholder → Tasks 5-7 ✓
  - Server validation w/ correct ErrCode + 400 → Tasks 3-4 ✓
  - Env-aware ID picking (sandbox vs live) → Task 4 ✓
  - Test cases 1-5 → Task 2 (round-trip), Task 4 (invalid → 400, empty no-op, stripe-org persisted-not-validated), Task 5 (UI predicate). All five mapped. ✓
- **Placeholder scan:** No "TODO", "fill in", or hand-wavy steps. Every code-changing step shows the exact code. ✓
- **Type / name consistency:**
  - `paddle_price_id`, `sandbox_paddle_price_id`, `validatePaddlePriceId`, `validatePaddlePriceIdsForItems`, `shouldShowPaddlePriceId`, `BasePricePaddleId`, `PaddlePriceIdInput` are spelled identically across every reference.
  - `ErrCode.InvalidInputs` matches `shared/enums/ErrCode.ts:28`. ✓
  - `ProcessorType.Paddle` matches `shared/models/genModels/genEnums.ts:11`. ✓
  - `AppEnv.Sandbox`/`AppEnv.Live` match `shared/models/genModels/genEnums.ts:1-4`. ✓
  - `RecaseError` from `@autumn/shared` matches `shared/api/errors/base/RecaseError.ts`. ✓

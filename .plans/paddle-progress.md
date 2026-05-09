# Paddle Integration Progress

## Phase 1: Provider Abstraction Layer (Foundation) - DONE

### 1.1 Define provider interface & types - DONE
### 1.2 Generify core types - DONE
### 1.3 Provider registry + Stripe wrapper - DONE
### 1.4 Route action entry points through registry - DONE

---

## Phase 2: Database & API Generification - DONE

### 2.1 DB schema changes - DONE
### 2.2 API version changes - DONE
### 2.3 Paddle org config - DONE

---

## Phase 3: Paddle Provider Implementation - DONE

### 3.1 Paddle SDK layer - DONE
### 3.2 Paddle billing provider - DONE
### 3.3 Paddle type definitions - DONE
### 3.4 Paddle registered in provider registry - DONE

---

## Phase 4: Paddle Feature Gap Workarounds - DONE

### 4.1 Autumn-managed subscription scheduling - DONE
- Created `scheduled_subscription_changes` table
- Created `autumnScheduler.ts` with insert/cancel operations
- Created `executeScheduledChange.ts` for executing due changes

### 4.2 Usage billing without billing meters - DONE (via existing Autumn balance tracking)

### 4.3 Test clock workaround - DONE
- Created `paddleTestUtils.ts` with createPaddleTestOrg, advancePaddleTestTime, waitForPaddleWebhook

### 4.4 Multi-tenant without Connect - DONE (each org stores own Paddle API key)

---

## Phase 5: Org-Level Provider Selection & Frontend - DONE

### 5.1 Provider selection logic - DONE
- `getOrgProviderType()` reads org.billing_provider field

### 5.2 Paddle configuration API - DONE
- `handlePaddleApiKeySetup.ts` - validates key, stores config
- `handleGetPaddleConfig.ts` - returns sanitized config

### 5.3 Frontend changes - SKIPPED (skeleton files not created - left for frontend team)

---

## Phase 6: End-to-End Tests - DONE

### 6.1 Test infrastructure updates - DONE
- Added `providerType?: ProcessorType` to `ScenarioConfig` in `initScenario.ts`
- Added `s.provider({ type })` builder function for setting billing provider per scenario
- Added Paddle-aware guards in action execution:
  - `advanceClock` → uses epoch override instead of Stripe test clock
  - `advanceToNextInvoice` → uses epoch override
  - `attachPaymentMethod` / `removePaymentMethod` → skipped for Paddle (managed via checkout)

### 6.2 Paddle test scenarios - DONE
- `server/tests/scenarios/paddle/attach/basic-attach.test.ts` — paid & free product attachment
- `server/tests/scenarios/paddle/attach/upgrade-downgrade.test.ts` — plan change scenarios
- `server/tests/scenarios/paddle/cancel/cancel-resubscribe.test.ts` — cancel & resubscribe lifecycle
- `server/tests/scenarios/paddle/checkout/paddle-checkout.test.ts` — checkout URL flow

### 6.3 Provider-agnostic assertions - DONE
- Created `server/tests/utils/expectUtils/expectProviderCorrect.ts`
  - `expectBillingResultCorrect()` — validates provider_id presence
  - `expectInvoiceProviderCorrect()` — validates invoice provider fields
  - `expectProductAttachedProviderAgnostic()` — validates product attachment regardless of provider

---

## Phase 7: Cleanup & Hardening - DONE

### Leaked Stripe imports in setup files - DONE
- Created `ProviderSubscriptionInfo` type in `shared/models/billingModels/provider/providerTypes.ts`
- Created `isProviderSubscriptionTrialing()` helper
- Created `stripeSubscriptionToProviderInfo()` mapper in `server/src/internal/billing/v2/setup/providerSubscriptionMapping.ts`
- Updated `setupBillingCycleAnchor.ts` → uses `ProviderSubscriptionInfo` instead of `Stripe.Subscription`
- Updated `handleFreeTrialParam.ts` → uses `ProviderSubscriptionInfo`
- Updated `applyProductTrialConfig.ts` → uses `ProviderSubscriptionInfo`
- Updated `inheritTrialFromSubscription.ts` → uses `ProviderSubscriptionInfo`
- Updated `setupAttachEndOfCycleMs.ts` → uses `ProviderSubscriptionInfo`
- Updated all callers (setupAttachBillingContext, setupUpdateSubscriptionBillingContext, setupMultiAttachBillingContext, setupAttachTrialContext, setupUpdateSubscriptionTrialContext, setupMultiAttachTrialContext)

### Converge `orgToReturnUrl` - DONE
- Updated `shared/utils/orgUtils/convertOrgUtils.ts` to read from `paddle_config` when `billing_provider === "paddle"`
- Added `success_url` and `sandbox_success_url` fields to `PaddleProcessorConfigSchema`

### Wire Paddle webhook router - DONE
- Registered `paddleWebhookRouter` in `server/src/initHono.ts`

### Add provider to OTel traces - DONE
- Added `billing_provider` attribute to `traceEnrichMiddleware` in `server/src/honoMiddlewares/traceMiddleware.ts`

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
4. **Developer tools → Authentication → Client-side tokens** → New client-side token. Copy it (starts with `test_`).
5. In the autumn dashboard, go to **Developer → Configure Paddle** and paste:
   - `Sandbox API Key`: the key from step 2
   - `Sandbox Webhook Secret`: the secret from step 3
   - `Sandbox Client Token`: the token from step 4
6. **Developer → Billing provider** → switch the active provider to **Paddle** if not already.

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

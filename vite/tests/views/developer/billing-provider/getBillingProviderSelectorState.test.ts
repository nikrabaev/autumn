import { describe, expect, test } from "bun:test";
import type { FrontendOrg } from "@autumn/shared";
import { getBillingProviderSelectorState } from "@/views/developer/billing-provider/getBillingProviderSelectorState";

const baseOrg = (overrides: Partial<FrontendOrg> = {}): FrontendOrg =>
	({
		id: "org_x",
		name: "Test",
		logo: null,
		slug: "test",
		stripe_connection: "default",
		stripe_connected: false,
		paddle_connected: false,
		billing_provider: null,
		master: null,
		through_master: false,
		processor_configs: {} as never,
		success_url: "",
		default_currency: "usd",
		test_pkey: null,
		live_pkey: null,
		onboarded: true,
		deployed: false,
		redis_config: null,
		created_at: 0,
		...overrides,
	}) as unknown as FrontendOrg;

describe("getBillingProviderSelectorState", () => {
	test("both providers connected, billing_provider=stripe → current=stripe, no hint, both options enabled", () => {
		const state = getBillingProviderSelectorState({
			org: baseOrg({
				stripe_connected: true,
				paddle_connected: true,
				billing_provider: "stripe",
			}),
		});

		expect(state.current).toBe("stripe");
		expect(state.disabled).toBe(false);
		expect(state.hint).toBeNull();
		expect(state.options).toEqual([
			{ value: "stripe", label: "Stripe", connected: true },
			{ value: "paddle", label: "Paddle", connected: true },
		]);
	});

	test("only stripe connected, billing_provider=null → current=stripe, paddle option disabled, hint mentions paddle setup", () => {
		const state = getBillingProviderSelectorState({
			org: baseOrg({ stripe_connected: true, billing_provider: null }),
		});

		expect(state.current).toBe("stripe");
		expect(state.disabled).toBe(false);
		expect(state.options[1]).toEqual({
			value: "paddle",
			label: "Paddle",
			connected: false,
		});
		expect(state.hint).toMatch(/paddle/i);
	});

	test("only paddle connected, billing_provider=paddle → current=paddle, stripe option disabled, hint mentions stripe setup", () => {
		const state = getBillingProviderSelectorState({
			org: baseOrg({ paddle_connected: true, billing_provider: "paddle" }),
		});

		expect(state.current).toBe("paddle");
		expect(state.disabled).toBe(false);
		expect(state.options[0]).toEqual({
			value: "stripe",
			label: "Stripe",
			connected: false,
		});
		expect(state.hint).toMatch(/stripe/i);
	});

	test("neither connected → current=stripe (default), both options disabled, trigger disabled, hint suggests configuring", () => {
		const state = getBillingProviderSelectorState({ org: baseOrg() });

		expect(state.current).toBe("stripe");
		expect(state.disabled).toBe(true);
		expect(state.options.every((o) => !o.connected)).toBe(true);
		expect(state.hint).toMatch(/configure/i);
	});

	test("billing_provider=paddle but paddle not connected (stale state) → current still 'paddle' so the UI mirrors the org row truthfully", () => {
		const state = getBillingProviderSelectorState({
			org: baseOrg({ stripe_connected: true, billing_provider: "paddle" }),
		});

		expect(state.current).toBe("paddle");
		expect(state.options[1].connected).toBe(false);
		expect(state.hint).toMatch(/paddle/i);
	});
});

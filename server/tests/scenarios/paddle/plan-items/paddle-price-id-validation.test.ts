import { describe, expect, test } from "bun:test";
import { AppEnv, ErrCode, ProcessorType } from "@autumn/shared";
import { validatePaddlePriceId } from "@/external/paddle/prices/validatePaddlePriceId.js";
import { validatePaddlePriceIdsForItems } from "@/external/paddle/prices/validatePaddlePriceIdsForItems.js";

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
					const err: Error & { code?: string } = new Error("price not found");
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
			const error = caught as {
				code: string;
				statusCode: number;
				message: string;
			};
			expect(error.code).toBe(ErrCode.InvalidInputs);
			expect(error.statusCode).toBe(400);
			expect(error.message).toContain("pri_bad");
			expect(error.message).toContain("pro / messages");
		}
	});
});

void AppEnv.Sandbox;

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

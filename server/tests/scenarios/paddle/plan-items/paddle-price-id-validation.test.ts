import { describe, expect, test } from "bun:test";
import { AppEnv, ErrCode } from "@autumn/shared";
import { validatePaddlePriceId } from "@/external/paddle/prices/validatePaddlePriceId.js";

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

void AppEnv.Sandbox;

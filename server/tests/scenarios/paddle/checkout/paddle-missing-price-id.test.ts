import { describe, test } from "bun:test";

// NOTE: Task 3 now enforces paddle_price_id at product save time (server-side
// validation in validatePaddlePriceIdsForItems), which means a paid product
// without paddle_price_id cannot be persisted via the public API. The runtime
// validation in buildPaddleCheckoutAction is therefore exercised only by the
// builder unit test (buildPaddleCheckoutAction.test.ts: "throws RecaseError ...
// missing paddle_price_id"). Re-enable this scenario test if Task 3's seed
// validation is relaxed or a fixture bypass is added.
describe.skip("paddle/checkout: missing paddle_price_id (skipped — Task 3 blocks at save)", () => {
	test.todo(
		"paid attach without paddle_price_id rejects with invalid_inputs",
		() => {},
	);
});

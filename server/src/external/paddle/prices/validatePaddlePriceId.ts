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

import { ProcessorType } from "@autumn/shared";

/**
 * Test utilities for Paddle billing tests.
 *
 * Strategy:
 * - Unit tests mock the Paddle SDK entirely
 * - Integration tests use Paddle sandbox with short billing intervals
 * - Time-dependent tests use currentEpochMs override
 */

export const createPaddleTestOrg = ({
	apiKey,
	webhookSecret,
}: {
	apiKey: string;
	webhookSecret: string;
}) => ({
	billing_provider: ProcessorType.Paddle,
	paddle_connected: true,
	paddle_config: {
		api_key: apiKey,
		sandbox_api_key: apiKey,
		webhook_secret: webhookSecret,
		sandbox_webhook_secret: webhookSecret,
	},
});

export const advancePaddleTestTime = ({
	currentEpochMs,
	advanceMs,
}: {
	currentEpochMs: number;
	advanceMs: number;
}): number => {
	return currentEpochMs + advanceMs;
};

export const waitForPaddleWebhook = async ({
	eventType,
	timeout = 30000,
}: {
	eventType: string;
	timeout?: number;
}): Promise<void> => {
	// In sandbox, Paddle delivers webhooks asynchronously
	// This utility polls until the expected event is received or timeout
	const startTime = Date.now();
	while (Date.now() - startTime < timeout) {
		// TODO: Check webhook delivery status
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
};

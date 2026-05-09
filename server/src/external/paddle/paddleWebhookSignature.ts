import {
	type AppEnv,
	ErrCode,
	InternalError,
	type Organization,
	RecaseError,
} from "@autumn/shared";
import {
	type EventEntity,
	Webhooks,
} from "@paddle/paddle-node-sdk";
import { getPaddleWebhookSecret } from "./paddleClient";

const PADDLE_SIGNATURE_HEADER_NAME = "Paddle-Signature";

const SDK_INVALID_HEADER_MESSAGE = "[Paddle] Invalid webhook signature";
const SDK_VERIFICATION_FAILED_MESSAGE =
	"[Paddle] Webhook signature verification failed";

/**
 * Verify a Paddle webhook and return the parsed event.
 *
 * Throws:
 *   - RecaseError(400, InvalidInputs) — missing or malformed signature header
 *   - RecaseError(401, FailedToVerifySecretKey) — HMAC mismatch / wrong secret /
 *     replay window exceeded
 *   - InternalError(500) — org has no paddle_config (misconfiguration)
 */
export const verifyPaddleWebhook = async ({
	rawBody,
	signatureHeader,
	organization,
	env,
}: {
	rawBody: string;
	signatureHeader: string | null | undefined;
	organization: Organization;
	env: AppEnv;
}): Promise<EventEntity> => {
	if (!signatureHeader) {
		throw new RecaseError({
			message: `Missing ${PADDLE_SIGNATURE_HEADER_NAME} header`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}

	let webhookSecret: string;
	try {
		webhookSecret = getPaddleWebhookSecret({ organization, env });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new InternalError({
			message: `Paddle is not configured for org: ${message}`,
			code: "paddle_not_configured",
			statusCode: 500,
		});
	}

	try {
		return await new Webhooks().unmarshal(
			rawBody,
			webhookSecret,
			signatureHeader,
		);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);

		if (message === SDK_INVALID_HEADER_MESSAGE) {
			throw new RecaseError({
				message: `Malformed ${PADDLE_SIGNATURE_HEADER_NAME} header`,
				code: ErrCode.InvalidInputs,
				statusCode: 400,
			});
		}

		if (message === SDK_VERIFICATION_FAILED_MESSAGE) {
			throw new RecaseError({
				message: "Paddle webhook signature verification failed",
				code: ErrCode.FailedToVerifySecretKey,
				statusCode: 401,
			});
		}

		// Anything else (JSON.parse error inside unmarshal after a valid sig, or
		// SDK upgrade behavior change) — bubble as a 400 invalid input rather
		// than 500, since it's still tied to caller input.
		throw new RecaseError({
			message: `Paddle webhook rejected: ${message}`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}
};

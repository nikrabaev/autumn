import { createHmac, timingSafeEqual } from "node:crypto";
import {
	type AppEnv,
	ErrCode,
	InternalError,
	type Organization,
	RecaseError,
} from "@autumn/shared";
import { type EventEntity, Webhooks } from "@paddle/paddle-node-sdk";
import { getPaddleWebhookSecret } from "./paddleClient";

const PADDLE_SIGNATURE_HEADER_NAME = "Paddle-Signature";

/**
 * Paddle's replay-attack window: reject requests whose `ts` is more than
 * this many seconds in the past.  Matches the SDK's MAX_VALID_TIME_DIFFERENCE.
 */
const MAX_VALID_TIME_DIFFERENCE_SECONDS = 5;

type ParsedPaddleSignature = { ts: number; h1: string };

/**
 * Parse the `Paddle-Signature` header into its `ts` and `h1` components.
 * Returns null if either field is missing or malformed.
 */
const parsePaddleSignatureHeader = (
	header: string,
): ParsedPaddleSignature | null => {
	let ts = "";
	let h1 = "";
	for (const part of header.split(";")) {
		const eqIndex = part.indexOf("=");
		if (eqIndex === -1) continue;
		const key = part.slice(0, eqIndex);
		const value = part.slice(eqIndex + 1);
		if (!value) continue;
		if (key === "ts") ts = value;
		else if (key === "h1") h1 = value;
	}
	if (!ts || !h1) return null;
	const tsNum = Number.parseInt(ts, 10);
	if (!Number.isFinite(tsNum)) return null;
	return { ts: tsNum, h1 };
};

/**
 * Verify a Paddle webhook using Node's built-in HMAC rather than the SDK's
 * runtime-provider mechanism (which requires runtime initialisation that Bun's
 * edge entry-point skips when `Webhooks` is used standalone).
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

	const parsed = parsePaddleSignatureHeader(signatureHeader);
	if (!parsed) {
		throw new RecaseError({
			message: `Malformed ${PADDLE_SIGNATURE_HEADER_NAME} header`,
			code: ErrCode.InvalidInputs,
			statusCode: 400,
		});
	}

	const nowSeconds = Math.floor(Date.now() / 1000);
	if (nowSeconds > parsed.ts + MAX_VALID_TIME_DIFFERENCE_SECONDS) {
		throw new RecaseError({
			message: "Paddle webhook timestamp expired (replay attack window)",
			code: ErrCode.FailedToVerifySecretKey,
			statusCode: 401,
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

	const payload = `${parsed.ts}:${rawBody}`;
	const computedHmac = createHmac("sha256", webhookSecret)
		.update(payload)
		.digest("hex");

	const computedBuffer = Buffer.from(computedHmac, "hex");
	const receivedBuffer = Buffer.from(parsed.h1, "hex");

	const isValid =
		computedBuffer.length === receivedBuffer.length &&
		timingSafeEqual(computedBuffer, receivedBuffer);

	if (!isValid) {
		throw new RecaseError({
			message: "Paddle webhook signature verification failed",
			code: ErrCode.FailedToVerifySecretKey,
			statusCode: 401,
		});
	}

	// Signature is valid — parse the event body via the SDK's fromJson.
	const parsedBody = JSON.parse(rawBody) as Parameters<
		typeof Webhooks.fromJson
	>[0];
	return Webhooks.fromJson(parsedBody);
};

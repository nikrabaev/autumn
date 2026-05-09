import { createHmac } from "node:crypto";

/**
 * Reproduce Paddle's `Paddle-Signature` HMAC for fixture webhook bodies.
 * Format matches @paddle/paddle-node-sdk's WebhooksValidator: `ts=<unix_s>;h1=<hex>`.
 * Secret is the per-org webhook secret (sandbox or live) returned by getPaddleWebhookSecret.
 *
 * Payload signed: `${tsSeconds}:${body}` with hex-encoded HMAC.
 * `tsSeconds` defaults to "now" so the SDK's 5-second skew window passes.
 */
export const paddleSign = ({
	body,
	secret,
	tsSeconds = Math.floor(Date.now() / 1000),
}: {
	body: string;
	secret: string;
	tsSeconds?: number;
}): string => {
	const payload = `${tsSeconds}:${body}`;
	const h1 = createHmac("sha256", secret).update(payload).digest("hex");
	return `ts=${tsSeconds};h1=${h1}`;
};

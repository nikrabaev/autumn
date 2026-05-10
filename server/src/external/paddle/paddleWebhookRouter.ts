import { type AppEnv, ErrCode, RecaseError } from "@autumn/shared";
import { EventName } from "@paddle/paddle-node-sdk";
import { Hono } from "hono";
import type { HonoEnv } from "@/honoUtils/HonoEnv";
import { OrgService } from "@/internal/orgs/OrgService";
import { verifyPaddleWebhook } from "./paddleWebhookSignature";
import { markPaddleEventProcessed } from "./webhookEvents/markPaddleEventProcessed";
import { handlePaddleSubscriptionCanceled } from "./webhookHandlers/handlePaddleSubscriptionCanceled";
import { handlePaddleSubscriptionCreated } from "./webhookHandlers/handlePaddleSubscriptionCreated";
import { handlePaddleSubscriptionUpdated } from "./webhookHandlers/handlePaddleSubscriptionUpdated";
import { handlePaddleTransactionCompleted } from "./webhookHandlers/handlePaddleTransactionCompleted";
import { handlePaddleTransactionPaid } from "./webhookHandlers/handlePaddleTransactionPaid";

export const paddleWebhookRouter = new Hono<HonoEnv>();

paddleWebhookRouter.post("/webhooks/paddle/:orgId/:env", async (c) => {
	const ctx = c.get("ctx");
	const { orgId, env } = c.req.param() as { orgId: string; env: AppEnv };

	const orgResult = await OrgService.getWithFeatures({
		db: ctx.db,
		orgId,
		env,
		allowNotFound: true,
	});

	if (!orgResult) {
		throw new RecaseError({
			message: `Organization ${orgId} not found`,
			code: ErrCode.OrgNotFound,
			statusCode: 404,
		});
	}

	const { org: organization } = orgResult;

	// Attach org to ctx so downstream handlers (Task 5 dedup gate, webhook
	// handlers) can read it via `ctx.org` without re-fetching.
	// Convention from baseMiddleware.ts:91 — overwrite ctx with merged shape.
	c.set("ctx", { ...ctx, org: organization });
	const ctxWithOrg = c.get("ctx");

	const rawBody = await c.req.text();
	const signatureHeader = c.req.header("Paddle-Signature") ?? null;

	const event = await verifyPaddleWebhook({
		rawBody,
		signatureHeader,
		organization,
		env,
	});

	ctx.logger.info("Paddle webhook verified", {
		orgId: organization.id,
		env,
		eventType: event.eventType,
		notificationId: event.notificationId,
	});

	// Idempotency gate: drop redeliveries before any handler runs. Paddle may
	// retry up to 5xx for ~3 days; we keep one row per notification_id (or
	// eventId fallback for sandbox simulator events that lack a notificationId).
	const dedupKey = event.notificationId ?? event.eventId;
	if (!dedupKey) {
		ctx.logger.warn("Paddle webhook missing notificationId and eventId; skipping");
		return c.json({ received: true });
	}
	const isNew = await markPaddleEventProcessed({
		db: ctx.db,
		notificationId: dedupKey,
		eventType: event.eventType,
		orgId: organization.id,
	});
	if (!isNew) {
		ctx.logger.info(
			`Paddle webhook ${event.eventType} ${dedupKey} already processed; skipping`,
		);
		return c.json({ received: true });
	}

	switch (event.eventType) {
		case EventName.SubscriptionCreated:
			await handlePaddleSubscriptionCreated({
				ctx: ctxWithOrg,
				subscription: event.data as never,
			});
			break;
		case EventName.SubscriptionUpdated:
			await handlePaddleSubscriptionUpdated({
				ctx: ctxWithOrg,
				subscription: event.data as never,
			});
			break;
		case EventName.SubscriptionCanceled:
			await handlePaddleSubscriptionCanceled({
				ctx: ctxWithOrg,
				subscription: event.data as never,
			});
			break;
		case EventName.TransactionCompleted:
			await handlePaddleTransactionCompleted({
				ctx: ctxWithOrg,
				transaction: event.data as never,
			});
			break;
		case EventName.TransactionPaid:
			await handlePaddleTransactionPaid({
				ctx: ctxWithOrg,
				transaction: event.data as never,
			});
			break;
		default:
			ctx.logger.info("Unhandled Paddle event", {
				eventType: event.eventType,
			});
	}

	return c.json({ received: true });
});

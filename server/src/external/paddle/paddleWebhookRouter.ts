import { EventName, type EventNotification } from "@paddle/paddle-node-sdk";
import { Hono } from "hono";
import type { HonoEnv } from "@/honoUtils/HonoEnv";
import { handlePaddleSubscriptionCanceled } from "./webhookHandlers/handlePaddleSubscriptionCanceled";
import { handlePaddleSubscriptionCreated } from "./webhookHandlers/handlePaddleSubscriptionCreated";
import { handlePaddleSubscriptionUpdated } from "./webhookHandlers/handlePaddleSubscriptionUpdated";
import { handlePaddleTransactionCompleted } from "./webhookHandlers/handlePaddleTransactionCompleted";
import { handlePaddleTransactionPaid } from "./webhookHandlers/handlePaddleTransactionPaid";

export const paddleWebhookRouter = new Hono<HonoEnv>();

paddleWebhookRouter.post("/webhooks/paddle/:orgId/:env", async (c) => {
	const ctx = c.get("ctx");
	const rawBody = await c.req.text();

	// TODO: Verify webhook signature using getPaddleWebhookSecret
	// For now, parse the event directly
	let event: EventNotification;
	try {
		event = JSON.parse(rawBody) as EventNotification;
	} catch {
		return c.json({ error: "Invalid webhook payload" }, 400);
	}

	ctx.logger.info(`Paddle webhook received: ${event.eventType}`);

	switch (event.eventType) {
		case EventName.SubscriptionCreated:
			await handlePaddleSubscriptionCreated({
				ctx,
				subscription: event.data as never,
			});
			break;
		case EventName.SubscriptionUpdated:
			await handlePaddleSubscriptionUpdated({
				ctx,
				subscription: event.data as never,
			});
			break;
		case EventName.SubscriptionCanceled:
			await handlePaddleSubscriptionCanceled({
				ctx,
				subscription: event.data as never,
			});
			break;
		case EventName.TransactionCompleted:
			await handlePaddleTransactionCompleted({
				ctx,
				transaction: event.data as never,
			});
			break;
		case EventName.TransactionPaid:
			await handlePaddleTransactionPaid({
				ctx,
				transaction: event.data as never,
			});
			break;
		default:
			ctx.logger.info(`Unhandled Paddle event: ${event.eventType}`);
	}

	return c.json({ received: true });
});

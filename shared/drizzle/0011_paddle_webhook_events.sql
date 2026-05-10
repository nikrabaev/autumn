CREATE TABLE IF NOT EXISTS "paddle_webhook_events" (
	"notification_id" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"org_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_paddle_webhook_events_org_received_at"
	ON "paddle_webhook_events" USING btree ("org_id", "received_at");

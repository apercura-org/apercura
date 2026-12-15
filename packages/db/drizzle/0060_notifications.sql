-- Notifications of the practitioner space, in the app, by email and by Web Push: the events told to
-- an account, their deliveries outside the app, the browsers that accepted push, and the channels
-- each account chose. Account data, never health data: `kind`, ids, dates and public professional
-- names, nothing about a patient. Written by the app and `jobs:tick notifications` only.
--
-- Safe on a live database: new tables, nothing existing changes (the foreign keys take a short
-- lock on "user" and "organization"). Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

CREATE TABLE "directory"."notification_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"subscription_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"last_error" text,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_deliveries_channel_check" CHECK ("directory"."notification_deliveries"."channel" in ('email', 'push')),
	CONSTRAINT "notification_deliveries_status_check" CHECK ("directory"."notification_deliveries"."status" in ('pending', 'sending', 'sent', 'skipped', 'dead'))
);
--> statement-breakpoint
CREATE TABLE "directory"."notification_preferences" (
	"user_id" text NOT NULL,
	"topic" text NOT NULL,
	"email" boolean NOT NULL,
	"push" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preferences_user_id_topic_pk" PRIMARY KEY("user_id","topic"),
	CONSTRAINT "notification_preferences_topic_check" CHECK ("directory"."notification_preferences"."topic" in ('bookings', 'account', 'locum'))
);
--> statement-breakpoint
CREATE TABLE "directory"."notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" text,
	"topic" text NOT NULL,
	"kind" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"path" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"urgent" boolean DEFAULT false NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_topic_check" CHECK ("directory"."notifications"."topic" in ('bookings', 'account', 'locum')),
	CONSTRAINT "notifications_path_check" CHECK ("directory"."notifications"."path" ~ '^/pro(/[A-Za-z0-9_-]+)+([?][A-Za-z0-9_=&-]+)?$')
);
--> statement-breakpoint
CREATE TABLE "directory"."push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "directory"."notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "directory"."notifications"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."notification_deliveries" ADD CONSTRAINT "notification_deliveries_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "directory"."push_subscriptions"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."notifications" ADD CONSTRAINT "notifications_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."notifications" ADD CONSTRAINT "notifications_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "notification_deliveries_target_uq" ON "directory"."notification_deliveries" USING btree ("notification_id","channel","subscription_id");
--> statement-breakpoint
CREATE INDEX "notification_deliveries_due_idx" ON "directory"."notification_deliveries" USING btree ("channel","next_attempt_at") WHERE "directory"."notification_deliveries"."status" in ('pending', 'sending');
--> statement-breakpoint
CREATE INDEX "notification_deliveries_finished_idx" ON "directory"."notification_deliveries" USING btree ("finished_at");
--> statement-breakpoint
CREATE INDEX "notification_deliveries_subscription_idx" ON "directory"."notification_deliveries" USING btree ("subscription_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_user_dedupe_uq" ON "directory"."notifications" USING btree ("user_id","dedupe_key");
--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "directory"."notifications" USING btree ("user_id","created_at","id");
--> statement-breakpoint
CREATE INDEX "notifications_unread_idx" ON "directory"."notifications" USING btree ("user_id") WHERE "directory"."notifications"."read_at" is null;
--> statement-breakpoint
CREATE INDEX "notifications_organization_idx" ON "directory"."notifications" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "notifications_created_idx" ON "directory"."notifications" USING btree ("created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "push_subscriptions_endpoint_uq" ON "directory"."push_subscriptions" USING btree ("endpoint");
--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "directory"."push_subscriptions" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "push_subscriptions_last_used_idx" ON "directory"."push_subscriptions" USING btree ("last_used_at");
--> statement-breakpoint

-- The default privileges of 0004 give the app its access and the read-only role a SELECT on whole
-- tables: both restated here. The import has none. Of the browsers (secret endpoints and keys) and
-- of each account's choices, the read-only role sees nothing; of the rest, only the columns that
-- tell whether messages leave, without whose they are.
REVOKE ALL ON
	directory.notifications,
	directory.notification_deliveries,
	directory.push_subscriptions,
	directory.notification_preferences
FROM apercura_app, apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
	directory.notifications,
	directory.notification_deliveries,
	directory.push_subscriptions,
	directory.notification_preferences
TO apercura_app;
--> statement-breakpoint
GRANT SELECT (id, topic, kind, urgent, created_at) ON directory.notifications TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (
	id, notification_id, channel, status, attempts, next_attempt_at, last_error, finished_at, created_at
) ON directory.notification_deliveries TO apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;

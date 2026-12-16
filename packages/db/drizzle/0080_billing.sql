-- Paid services (FEATURE_BILLING, docs/billing.md): a new schema, `billing`, with the practices as
-- customers of Stripe, their subscriptions, the events Stripe sent and what each practice used.
--
-- - No card, no address, no invoice: Stripe keeps them. No patient data either. Only the app's role
--   is granted anything: the schema is not one of those the default privileges (0004) cover, so the
--   import, the read-only role and the jobs' role reach nothing here without a grant, and get none.
-- - A customer outlives its organization (the key is set to null), so that a closed practice's
--   subscription can still be cancelled; nothing here blocks a deletion in `directory`.
--
-- Safe on a live database: new, empty tables only. The foreign key locks `organization` against
-- writes for an instant; each statement waits at most 5 seconds for a lock, then the migration
-- fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE SCHEMA "billing";
--> statement-breakpoint
CREATE TABLE "billing"."customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text,
	"stripe_customer_id" text,
	"spending_cap_cents" integer,
	"cap_reached_for" timestamp with time zone,
	"cap_told_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_cap_check" CHECK ("billing"."customers"."spending_cap_cents" between 0 and 1000000),
	CONSTRAINT "customers_stripe_check" CHECK ("billing"."customers"."stripe_customer_id" ~ '^cus_[A-Za-z0-9_]+$')
);
--> statement-breakpoint
CREATE TABLE "billing"."events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing"."subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"customer_id" uuid NOT NULL,
	"plan_key" text,
	"status" text NOT NULL,
	"rates" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"cancel_at" timestamp with time zone,
	"started_at" timestamp with time zone NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "subscriptions_id_check" CHECK ("billing"."subscriptions"."id" ~ '^sub_[A-Za-z0-9_]+$'),
	CONSTRAINT "subscriptions_status_check" CHECK ("billing"."subscriptions"."status" in ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
	CONSTRAINT "subscriptions_period_check" CHECK ("billing"."subscriptions"."current_period_start" <= "billing"."subscriptions"."current_period_end")
);
--> statement-breakpoint
CREATE TABLE "billing"."usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"quantity" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"reported_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unsure_since" timestamp with time zone,
	"abandoned_at" timestamp with time zone,
	CONSTRAINT "usage_kind_check" CHECK ("billing"."usage"."kind" in ('voice_minute', 'sms')),
	CONSTRAINT "usage_quantity_check" CHECK ("billing"."usage"."quantity" between 1 and 100000),
	CONSTRAINT "usage_key_check" CHECK (char_length("billing"."usage"."idempotency_key") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "billing"."customers" ADD CONSTRAINT "customers_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "billing"."subscriptions" ADD CONSTRAINT "subscriptions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "billing"."customers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "billing"."usage" ADD CONSTRAINT "usage_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "billing"."customers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "customers_organization_uq" ON "billing"."customers" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "customers_stripe_uq" ON "billing"."customers" USING btree ("stripe_customer_id");
--> statement-breakpoint
CREATE INDEX "customers_closed_idx" ON "billing"."customers" USING btree ("next_attempt_at") WHERE "billing"."customers"."closed_at" is not null or "billing"."customers"."organization_id" is null;
--> statement-breakpoint
CREATE INDEX "customers_cap_untold_idx" ON "billing"."customers" USING btree ("cap_reached_for") WHERE "billing"."customers"."cap_reached_for" is not null and "billing"."customers"."cap_told_at" is null;
--> statement-breakpoint
CREATE INDEX "events_due_idx" ON "billing"."events" USING btree ("next_attempt_at") WHERE "billing"."events"."processed_at" is null;
--> statement-breakpoint
CREATE INDEX "events_received_idx" ON "billing"."events" USING btree ("received_at");
--> statement-breakpoint
CREATE INDEX "subscriptions_customer_idx" ON "billing"."subscriptions" USING btree ("customer_id");
--> statement-breakpoint
CREATE INDEX "subscriptions_period_idx" ON "billing"."subscriptions" USING btree ("current_period_end");
--> statement-breakpoint
CREATE UNIQUE INDEX "usage_key_uq" ON "billing"."usage" USING btree ("customer_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "usage_period_idx" ON "billing"."usage" USING btree ("customer_id","occurred_at");
--> statement-breakpoint
CREATE INDEX "usage_occurred_idx" ON "billing"."usage" USING btree ("occurred_at");
--> statement-breakpoint
CREATE INDEX "usage_due_idx" ON "billing"."usage" USING btree ("next_attempt_at") WHERE "billing"."usage"."reported_at" is null and "billing"."usage"."abandoned_at" is null;
--> statement-breakpoint

GRANT USAGE ON SCHEMA billing TO apercura_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
	billing.customers, billing.subscriptions, billing.events, billing.usage
TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;

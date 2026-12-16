-- Waiting list and "a slot has come free" alerts (packages/db/src/schema/care.ts,
-- apps/web/src/server/booking/waitlist).
--
-- 1. care.waitlist_entries: people who asked to be told of an earlier slot. Their address is
--    encrypted with the organization's data key (AAD `waitlist_entries.email_enc.<id>`).
-- 2. care.waitlist_alerts: which start was told, and when. No personal data.
-- 3. care.waitlist_ended_counts: how many people left a list, by month and reason.
-- 4. care.calendars: the switch "Offer the waiting list" (off) and the job's last pass.
-- 5. care.otp_challenges and care.outbox: the entry a code or an email belongs to.
--
-- Safe on a live database: three new, empty tables; columns that are nullable or have a constant
-- default, recorded without rewriting the table. The foreign keys and the partial indexes of the
-- new columns scan care.otp_challenges and care.outbox once (a day of codes, thirty days of
-- emails). Each statement waits at most 5 seconds for its lock, then the migration fails and can
-- be run again. Forward-only.
--
-- Grants: the app's tables. Nothing for the import. apercura_readonly reads what is neither
-- secret nor personal: never the address, its blind index, the access token hash or what suits
-- the person.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."waitlist_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"calendar_id" uuid NOT NULL,
	"entry_id" uuid,
	"appointment_type_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"sent_at" timestamp with time zone,
	"gone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_alerts_status_check" CHECK ("care"."waitlist_alerts"."status" in ('queued', 'sent', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "care"."waitlist_ended_counts" (
	"organization_id" text NOT NULL,
	"calendar_id" uuid NOT NULL,
	"month" date NOT NULL,
	"reason" text NOT NULL,
	"people" integer NOT NULL,
	CONSTRAINT "waitlist_ended_counts_calendar_id_month_reason_pk" PRIMARY KEY("calendar_id","month","reason"),
	CONSTRAINT "waitlist_ended_counts_reason_check" CHECK ("care"."waitlist_ended_counts"."reason" in ('booked', 'expired', 'alert_limit', 'withdrawn', 'calendar_closed', 'undeliverable'))
);
--> statement-breakpoint
CREATE TABLE "care"."waitlist_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"calendar_id" uuid NOT NULL,
	"appointment_type_id" uuid NOT NULL,
	"status" text DEFAULT 'unconfirmed' NOT NULL,
	"email_enc" text NOT NULL,
	"email_bidx" text NOT NULL,
	"locale" text DEFAULT 'fr' NOT NULL,
	"last_date" date NOT NULL,
	"weekdays" smallint[] NOT NULL,
	"day_halves" text[] NOT NULL,
	"access_token_hash" text NOT NULL,
	"known_free_at" timestamp with time zone,
	"alerts_sent" integer DEFAULT 0 NOT NULL,
	"last_alert_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_entries_status_check" CHECK ("care"."waitlist_entries"."status" in ('unconfirmed', 'active')),
	CONSTRAINT "waitlist_entries_confirmed_check" CHECK (("care"."waitlist_entries"."status" = 'active') = ("care"."waitlist_entries"."confirmed_at" is not null)),
	CONSTRAINT "waitlist_entries_locale_check" CHECK ("care"."waitlist_entries"."locale" in ('fr', 'en', 'de', 'es', 'it')),
	CONSTRAINT "waitlist_entries_weekdays_check" CHECK (cardinality("care"."waitlist_entries"."weekdays") between 1 and 7 and "care"."waitlist_entries"."weekdays" <@ '{1,2,3,4,5,6,7}'::smallint[]),
	CONSTRAINT "waitlist_entries_day_halves_check" CHECK (cardinality("care"."waitlist_entries"."day_halves") between 1 and 2 and "care"."waitlist_entries"."day_halves" <@ '{morning,afternoon}'::text[]),
	CONSTRAINT "waitlist_entries_alerts_check" CHECK ("care"."waitlist_entries"."alerts_sent" between 0 and 5)
);
--> statement-breakpoint
ALTER TABLE "care"."calendars" ADD COLUMN "waitlist_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "care"."calendars" ADD COLUMN "waitlist_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "care"."otp_challenges" ADD COLUMN "waitlist_entry_id" uuid;--> statement-breakpoint
ALTER TABLE "care"."outbox" ADD COLUMN "waitlist_entry_id" uuid;--> statement-breakpoint
ALTER TABLE "care"."outbox" ADD COLUMN "waitlist_alert_id" uuid;--> statement-breakpoint
ALTER TABLE "care"."waitlist_alerts" ADD CONSTRAINT "waitlist_alerts_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."waitlist_alerts" ADD CONSTRAINT "waitlist_alerts_entry_id_waitlist_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "care"."waitlist_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."waitlist_alerts" ADD CONSTRAINT "waitlist_alerts_appointment_type_id_appointment_types_id_fk" FOREIGN KEY ("appointment_type_id") REFERENCES "care"."appointment_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."waitlist_ended_counts" ADD CONSTRAINT "waitlist_ended_counts_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."waitlist_entries" ADD CONSTRAINT "waitlist_entries_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."waitlist_entries" ADD CONSTRAINT "waitlist_entries_appointment_type_id_appointment_types_id_fk" FOREIGN KEY ("appointment_type_id") REFERENCES "care"."appointment_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "waitlist_alerts_calendar_idx" ON "care"."waitlist_alerts" USING btree ("calendar_id","starts_at");--> statement-breakpoint
CREATE INDEX "waitlist_alerts_entry_idx" ON "care"."waitlist_alerts" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "waitlist_alerts_type_idx" ON "care"."waitlist_alerts" USING btree ("appointment_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "waitlist_entries_access_token_hash_uq" ON "care"."waitlist_entries" USING btree ("access_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "waitlist_entries_active_uq" ON "care"."waitlist_entries" USING btree ("calendar_id","appointment_type_id","email_bidx") WHERE "care"."waitlist_entries"."status" = 'active';--> statement-breakpoint
CREATE INDEX "waitlist_entries_order_idx" ON "care"."waitlist_entries" USING btree ("calendar_id","confirmed_at") WHERE "care"."waitlist_entries"."status" = 'active';--> statement-breakpoint
CREATE INDEX "waitlist_entries_type_idx" ON "care"."waitlist_entries" USING btree ("appointment_type_id");--> statement-breakpoint
CREATE INDEX "waitlist_entries_unconfirmed_idx" ON "care"."waitlist_entries" USING btree ("created_at") WHERE "care"."waitlist_entries"."status" = 'unconfirmed';--> statement-breakpoint
ALTER TABLE "care"."otp_challenges" ADD CONSTRAINT "otp_challenges_waitlist_entry_id_waitlist_entries_id_fk" FOREIGN KEY ("waitlist_entry_id") REFERENCES "care"."waitlist_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."outbox" ADD CONSTRAINT "outbox_waitlist_entry_id_waitlist_entries_id_fk" FOREIGN KEY ("waitlist_entry_id") REFERENCES "care"."waitlist_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."outbox" ADD CONSTRAINT "outbox_waitlist_alert_id_waitlist_alerts_id_fk" FOREIGN KEY ("waitlist_alert_id") REFERENCES "care"."waitlist_alerts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "otp_challenges_waitlist_entry_idx" ON "care"."otp_challenges" USING btree ("waitlist_entry_id","created_at") WHERE "care"."otp_challenges"."waitlist_entry_id" is not null;--> statement-breakpoint
CREATE INDEX "outbox_waitlist_entry_idx" ON "care"."outbox" USING btree ("waitlist_entry_id") WHERE "care"."outbox"."waitlist_entry_id" is not null;--> statement-breakpoint
CREATE INDEX "outbox_waitlist_alert_idx" ON "care"."outbox" USING btree ("waitlist_alert_id") WHERE "care"."outbox"."waitlist_alert_id" is not null;
--> statement-breakpoint

-- The default privileges of 0004 open new tables to both roles: stated, then narrowed.
REVOKE ALL ON care.waitlist_entries, care.waitlist_alerts, care.waitlist_ended_counts FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON care.waitlist_entries, care.waitlist_alerts, care.waitlist_ended_counts TO apercura_app;
--> statement-breakpoint
GRANT SELECT (
	id, organization_id, calendar_id, status, alerts_sent, last_alert_at, confirmed_at, created_at,
	updated_at
) ON care.waitlist_entries TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT ON care.waitlist_alerts, care.waitlist_ended_counts TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (waitlist_enabled, waitlist_checked_at) ON care.calendars TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (waitlist_entry_id) ON care.otp_challenges TO apercura_readonly;
--> statement-breakpoint
RESET lock_timeout;

-- Text message reminders of appointments (FEATURE_SMS, packages/db/src/schema/sms.ts, docs/sms.md).
--
-- 1. care.sms_settings: what each practice chose (off without a row, the delay, the monthly cap).
-- 2. care.sms_consents: that a patient agreed to a text message about one appointment, and when
--    they changed their mind.
-- 3. care.sms_outbox: the messages to send, one at most per appointment and kind.
--
-- No number, encrypted or not, and no text in any of them: both are read from the appointment when
-- the message leaves. Everything cascades from the appointment and the organization, so practice
-- closure needs no new step.
--
-- Safe on a live database: three new, empty tables. The foreign keys lock care.appointments and
-- directory.organization against writes for an instant; each statement waits at most 5 seconds for
-- its lock, then the migration fails and can be run again. Forward-only.
--
-- Grants: the app's tables. Nothing for the import. apercura_readonly reads the settings and the
-- state of the messages, never who agreed to one nor the provider's number for it, which leads to
-- the patient's in the provider's own records.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."sms_consents" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"withdrawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "care"."sms_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"appointment_id" uuid NOT NULL,
	"kind" text DEFAULT 'reminder' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"segments" integer,
	"month" date,
	"provider" text,
	"provider_message_id" text,
	"last_error" text,
	"sent_at" timestamp with time zone,
	"delivery" text,
	"reported_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_outbox_kind_check" CHECK ("care"."sms_outbox"."kind" in ('reminder')),
	CONSTRAINT "sms_outbox_status_check" CHECK ("care"."sms_outbox"."status" in ('pending', 'sending', 'sent', 'skipped', 'failed')),
	CONSTRAINT "sms_outbox_month_check" CHECK (("care"."sms_outbox"."segments" is null) = ("care"."sms_outbox"."month" is null)),
	CONSTRAINT "sms_outbox_delivery_check" CHECK ("care"."sms_outbox"."delivery" in ('delivered', 'undelivered'))
);
--> statement-breakpoint
CREATE TABLE "care"."sms_settings" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"delay_hours" smallint DEFAULT 24 NOT NULL,
	"monthly_cap" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_settings_delay_check" CHECK ("care"."sms_settings"."delay_hours" in (24, 48)),
	CONSTRAINT "sms_settings_cap_check" CHECK ("care"."sms_settings"."monthly_cap" between 1 and 100000)
);
--> statement-breakpoint
ALTER TABLE "care"."sms_consents" ADD CONSTRAINT "sms_consents_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."sms_outbox" ADD CONSTRAINT "sms_outbox_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."sms_settings" ADD CONSTRAINT "sms_settings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "sms_consents_organization_idx" ON "care"."sms_consents" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sms_outbox_appointment_kind_uq" ON "care"."sms_outbox" USING btree ("appointment_id","kind");
--> statement-breakpoint
CREATE INDEX "sms_outbox_due_idx" ON "care"."sms_outbox" USING btree ("next_attempt_at") WHERE "care"."sms_outbox"."status" in ('pending', 'sending');
--> statement-breakpoint
CREATE INDEX "sms_outbox_month_idx" ON "care"."sms_outbox" USING btree ("organization_id","month");
--> statement-breakpoint
CREATE INDEX "sms_outbox_provider_message_idx" ON "care"."sms_outbox" USING btree ("provider","provider_message_id") WHERE "care"."sms_outbox"."provider_message_id" is not null;
--> statement-breakpoint

-- The default privileges of 0004 open new tables to both roles: stated, then narrowed.
REVOKE ALL ON care.sms_settings, care.sms_consents, care.sms_outbox FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON care.sms_settings, care.sms_consents, care.sms_outbox TO apercura_app;
--> statement-breakpoint
GRANT SELECT ON care.sms_settings TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (
	id, organization_id, kind, status, attempts, next_attempt_at, segments, month, provider,
	last_error, sent_at, delivery, reported_at, created_at
) ON care.sms_outbox TO apercura_readonly;
--> statement-breakpoint
RESET lock_timeout;

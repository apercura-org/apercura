-- Messages between a practice and the patient of an appointment
-- (packages/db/src/schema/patient-messages.ts, docs/patient-messages.md).
--
-- 1. care.message_threads: one per appointment, how far each side has read, and whether the
--    practice closed it.
-- 2. care.appointment_messages: the messages, their text encrypted with the organization's data
--    key (AAD `appointment_messages.text_enc.<id>`).
-- 3. care.calendars: the switch "Patients may write to the practice" (off).
-- 4. The alerts gain one topic, `patient_messages`.
--
-- Safe on a live database: two new, empty tables, and a column with a constant default, recorded
-- without rewriting the table. The foreign keys take a short lock on care.appointments and
-- directory.user. The topic checks of two small tables are replaced by wider ones, each read once
-- under its lock; the version still running writes none of the new topic. Each statement waits at most 5 seconds for its lock, then the migration fails
-- and can be run again. Forward-only.
--
-- Grants: the app's tables. Nothing for the import. Nothing for apercura_readonly either: that
-- somebody wrote to a practice about an appointment is already about their health.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."message_threads" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone,
	"practice_read_up_to" integer DEFAULT 0 NOT NULL,
	"patient_read_up_to" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_threads_read_check" CHECK ("care"."message_threads"."practice_read_up_to" between 0 and "care"."message_threads"."last_number" and "care"."message_threads"."patient_read_up_to" between 0 and "care"."message_threads"."last_number"),
	CONSTRAINT "message_threads_last_check" CHECK (("care"."message_threads"."last_number" = 0) = ("care"."message_threads"."last_message_at" is null))
);
--> statement-breakpoint
CREATE TABLE "care"."appointment_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"appointment_id" uuid NOT NULL,
	"organization_id" text NOT NULL,
	"number" integer NOT NULL,
	"side" text NOT NULL,
	"author_user_id" text,
	"text_enc" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_messages_side_check" CHECK ("care"."appointment_messages"."side" in ('patient', 'practice')),
	CONSTRAINT "appointment_messages_author_check" CHECK ("care"."appointment_messages"."side" = 'practice' or "care"."appointment_messages"."author_user_id" is null)
);
--> statement-breakpoint
ALTER TABLE "care"."calendars" ADD COLUMN "patient_messages_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "care"."message_threads" ADD CONSTRAINT "message_threads_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."appointment_messages" ADD CONSTRAINT "appointment_messages_thread_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."message_threads"("appointment_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."appointment_messages" ADD CONSTRAINT "appointment_messages_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "message_threads_list_idx" ON "care"."message_threads" USING btree ("organization_id","last_message_at","appointment_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "appointment_messages_number_uq" ON "care"."appointment_messages" USING btree ("appointment_id","number");
--> statement-breakpoint
CREATE INDEX "appointment_messages_author_idx" ON "care"."appointment_messages" USING btree ("author_user_id");
--> statement-breakpoint
ALTER TABLE "directory"."notification_preferences" DROP CONSTRAINT "notification_preferences_topic_check";
--> statement-breakpoint
ALTER TABLE "directory"."notification_preferences" ADD CONSTRAINT "notification_preferences_topic_check" CHECK ("directory"."notification_preferences"."topic" in ('bookings', 'patient_messages', 'account', 'locum', 'messages'));
--> statement-breakpoint
ALTER TABLE "directory"."notifications" DROP CONSTRAINT "notifications_topic_check";
--> statement-breakpoint
ALTER TABLE "directory"."notifications" ADD CONSTRAINT "notifications_topic_check" CHECK ("directory"."notifications"."topic" in ('bookings', 'patient_messages', 'account', 'locum', 'messages'));
--> statement-breakpoint
REVOKE ALL ON care.message_threads, care.appointment_messages
	FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON care.message_threads, care.appointment_messages
	TO apercura_app;
--> statement-breakpoint
GRANT SELECT (patient_messages_enabled) ON care.calendars TO apercura_readonly;
--> statement-breakpoint
RESET lock_timeout;

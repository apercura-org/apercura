-- The phone assistant (FEATURE_VOICE_ASSISTANT, docs/voice-assistant.md): what a practice lets it
-- do, its calls, the messages it took, and the codes that cancel the appointments it booked.
--
-- - Every *_enc column is ciphertext under the practice's data key. A check holds that an ended
--   call keeps no number, and no conversation without its date of erasure.
-- - care.appointments accepts one more source, `phone`. The new check is added NOT VALID, then
--   validated: it is wider than the old one, so every row passes, and the validation does not
--   block writes.
-- - Nothing for the import (apercura_etl). The read-only role sees the settings and the technical
--   columns of calls and messages, never a ciphertext nor a code's hash.
--
-- Safe on a live database: new, empty tables. Foreign keys and the check lock the tables they name
-- for an instant; each statement waits at most 5 seconds for a lock, then the migration fails and
-- can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."voice_assistants" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"practitioner_id" integer NOT NULL,
	"line_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"practice_name" text,
	"language" text DEFAULT 'fr' NOT NULL,
	"may_book" boolean DEFAULT true NOT NULL,
	"may_cancel" boolean DEFAULT true NOT NULL,
	"may_take_messages" boolean DEFAULT true NOT NULL,
	"may_take_home_visits" boolean DEFAULT false NOT NULL,
	"transfer_number" text,
	"keep_transcripts" boolean DEFAULT false NOT NULL,
	"transcript_days" smallint DEFAULT 30 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voice_assistants_language_check" CHECK ("care"."voice_assistants"."language" in ('fr', 'en', 'de', 'es', 'it')),
	CONSTRAINT "voice_assistants_name_check" CHECK (char_length("care"."voice_assistants"."practice_name") between 1 and 120),
	CONSTRAINT "voice_assistants_transfer_check" CHECK ("care"."voice_assistants"."transfer_number" ~ '^\+[1-9][0-9]{6,14}$'),
	CONSTRAINT "voice_assistants_days_check" CHECK ("care"."voice_assistants"."transcript_days" between 1 and 30)
);
--> statement-breakpoint
CREATE TABLE "care"."voice_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"provider_call_id" text,
	"simulated" boolean DEFAULT false NOT NULL,
	"language" text NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"state" jsonb NOT NULL,
	"outcome" text,
	"emergency" boolean DEFAULT false NOT NULL,
	"transferred" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"tokens" integer DEFAULT 0 NOT NULL,
	"caller_enc" text,
	"keep_days" smallint,
	"conversation_enc" text,
	"transcript_until" timestamp with time zone,
	"last_turn" integer DEFAULT 0 NOT NULL,
	"last_reply_enc" text,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	CONSTRAINT "voice_calls_status_check" CHECK ("care"."voice_calls"."status" in ('live', 'ended')),
	CONSTRAINT "voice_calls_ended_check" CHECK (("care"."voice_calls"."status" = 'ended') = ("care"."voice_calls"."ended_at" is not null and "care"."voice_calls"."outcome" is not null)),
	CONSTRAINT "voice_calls_erased_check" CHECK ("care"."voice_calls"."status" = 'live' or ("care"."voice_calls"."caller_enc" is null and "care"."voice_calls"."last_reply_enc" is null and ("care"."voice_calls"."conversation_enc" is null) = ("care"."voice_calls"."transcript_until" is null)))
);
--> statement-breakpoint
CREATE TABLE "care"."voice_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"call_id" uuid,
	"call_turn" integer NOT NULL,
	"kind" text NOT NULL,
	"name_enc" text NOT NULL,
	"phone_enc" text,
	"text_enc" text NOT NULL,
	"address_enc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone,
	"handled_by" text,
	CONSTRAINT "voice_messages_kind_check" CHECK ("care"."voice_messages"."kind" in ('message', 'home_visit'))
);
--> statement-breakpoint
CREATE TABLE "care"."voice_bookings" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"code_salt" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "care"."voice_assistants" ADD CONSTRAINT "voice_assistants_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_assistants" ADD CONSTRAINT "voice_assistants_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_calls" ADD CONSTRAINT "voice_calls_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_messages" ADD CONSTRAINT "voice_messages_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_messages" ADD CONSTRAINT "voice_messages_call_id_voice_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "care"."voice_calls"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_messages" ADD CONSTRAINT "voice_messages_handled_by_user_id_fk" FOREIGN KEY ("handled_by") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_bookings" ADD CONSTRAINT "voice_bookings_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."voice_bookings" ADD CONSTRAINT "voice_bookings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "voice_assistants_line_uq" ON "care"."voice_assistants" USING btree ("line_id");
--> statement-breakpoint
CREATE INDEX "voice_assistants_practitioner_idx" ON "care"."voice_assistants" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "voice_calls_provider_uq" ON "care"."voice_calls" USING btree ("organization_id","provider_call_id");
--> statement-breakpoint
CREATE INDEX "voice_calls_organization_idx" ON "care"."voice_calls" USING btree ("organization_id","started_at");
--> statement-breakpoint
CREATE INDEX "voice_calls_live_idx" ON "care"."voice_calls" USING btree ("started_at") WHERE "care"."voice_calls"."status" = 'live';
--> statement-breakpoint
CREATE INDEX "voice_calls_transcript_idx" ON "care"."voice_calls" USING btree ("transcript_until") WHERE "care"."voice_calls"."transcript_until" is not null;
--> statement-breakpoint
CREATE INDEX "voice_messages_organization_idx" ON "care"."voice_messages" USING btree ("organization_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "voice_messages_call_turn_uq" ON "care"."voice_messages" USING btree ("call_id","call_turn");
--> statement-breakpoint
CREATE INDEX "voice_messages_user_idx" ON "care"."voice_messages" USING btree ("handled_by");
--> statement-breakpoint
CREATE INDEX "voice_bookings_organization_idx" ON "care"."voice_bookings" USING btree ("organization_id");
--> statement-breakpoint
ALTER TABLE "care"."appointments" DROP CONSTRAINT "appointments_source_check";
--> statement-breakpoint
ALTER TABLE "care"."appointments" ADD CONSTRAINT "appointments_source_check" CHECK ("care"."appointments"."source" in ('online', 'practice', 'phone')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "care"."appointments" VALIDATE CONSTRAINT "appointments_source_check";
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	care.voice_assistants, care.voice_calls, care.voice_messages, care.voice_bookings
TO apercura_app;
--> statement-breakpoint
-- The default privileges of 0004 give the read-only role every new table of `care`.
REVOKE ALL ON
	care.voice_assistants, care.voice_calls, care.voice_messages, care.voice_bookings
FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT (
	organization_id, practitioner_id, line_id, enabled, language, may_book, may_cancel,
	may_take_messages, may_take_home_visits, keep_transcripts, transcript_days, created_at, updated_at
) ON care.voice_assistants TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (
	id, organization_id, simulated, language, status, outcome, emergency, transferred, started_at,
	ended_at, tokens, transcript_until, last_turn
) ON care.voice_calls TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (id, organization_id, call_id, kind, created_at, handled_at)
ON care.voice_messages TO apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;

-- Video consultations (FEATURE_TELECONSULTATION, packages/db/src/schema/teleconsultation.ts).
--
-- - care.video_appointment_types: the appointment types a practice holds by video.
-- - care.video_consultations: the call of each appointment booked with one: the name of its open
--   room, who waits, and the three facts that stay (started, ended, which side came).
--
-- For the app's role alone: that someone consulted by video is health data, and a room's name is
-- not for a person reading the database. Nothing for the import (apercura_etl), as everywhere in
-- `care`. Both tables follow their appointment or type by cascade, so practice closure needs no
-- new step.
--
-- Safe on a live database: new, empty tables only. The foreign keys lock care.appointment_types
-- and care.appointments against writes for an instant; each statement waits at most 5 seconds for
-- a lock, then the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."video_appointment_types" (
	"appointment_type_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care"."video_consultations" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"room_name" text,
	"patient_waiting_at" timestamp with time zone,
	"admitted_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"practitioner_present" boolean DEFAULT false NOT NULL,
	"patient_present" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "video_consultations_times_check" CHECK ("care"."video_consultations"."ended_at" is null or "care"."video_consultations"."started_at" is null or "care"."video_consultations"."ended_at" >= "care"."video_consultations"."started_at")
);
--> statement-breakpoint
ALTER TABLE "care"."video_appointment_types" ADD CONSTRAINT "video_appointment_types_appointment_type_id_appointment_types_id_fk" FOREIGN KEY ("appointment_type_id") REFERENCES "care"."appointment_types"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."video_consultations" ADD CONSTRAINT "video_consultations_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "video_appointment_types_organization_idx" ON "care"."video_appointment_types" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "video_consultations_organization_idx" ON "care"."video_consultations" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "video_consultations_open_idx" ON "care"."video_consultations" USING btree ("appointment_id") WHERE "care"."video_consultations"."room_name" is not null or "care"."video_consultations"."patient_waiting_at" is not null or "care"."video_consultations"."admitted_at" is not null;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	care.video_appointment_types, care.video_consultations
TO apercura_app;
--> statement-breakpoint
-- The default privileges of 0004 give the read-only role every new table of `care`.
REVOKE ALL ON
	care.video_appointment_types, care.video_consultations
FROM apercura_etl, apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;

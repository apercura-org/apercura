-- "Tell me when a practitioner nearby takes new patients", without an account (FEATURE_NEW_PATIENT_ALERTS,
-- packages/db/src/schema/new-patient-alerts.ts, docs/new-patient-alerts.md).
--
-- 1. care.new_patient_alert_recipients: one row per address, encrypted with the platform key (AAD
--    `platform:new_patient_alert_recipients.email_enc.<id>`) and known by a keyed hash.
-- 2. care.new_patient_alerts: what each address asked: a specialty, a place, a radius.
-- 3. care.new_patient_alert_pages: which page an address was told of, and when.
-- 4. care.new_patient_openings: the statements "takes new patients" the job has seen, so that it
--    knows which ones are new. No personal data of a patient.
--
-- Safe on a live database: four new, empty tables. Their foreign keys need a brief lock on
-- directory.places, directory.practitioners and directory.sites: each statement waits at most
-- 5 seconds for it, then the migration fails and can be run again. Forward-only.
--
-- Grants: the app's tables alone. The specialty somebody looks for can say something about their
-- health: nothing for the import nor for the read-only role.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."new_patient_alert_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email_enc" text NOT NULL,
	"email_bidx" text NOT NULL,
	"last_message_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care"."new_patient_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" uuid NOT NULL,
	"status" text DEFAULT 'unconfirmed' NOT NULL,
	"listing_slug" text NOT NULL,
	"place_id" integer NOT NULL,
	"radius_km" smallint NOT NULL,
	"locale" text DEFAULT 'fr' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"renewal_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "new_patient_alerts_status_check" CHECK ("care"."new_patient_alerts"."status" in ('unconfirmed', 'active')),
	CONSTRAINT "new_patient_alerts_confirmed_check" CHECK (("care"."new_patient_alerts"."status" = 'active') = ("care"."new_patient_alerts"."confirmed_at" is not null and "care"."new_patient_alerts"."checked_at" is not null)),
	CONSTRAINT "new_patient_alerts_radius_check" CHECK ("care"."new_patient_alerts"."radius_km" in (10, 20, 50)),
	CONSTRAINT "new_patient_alerts_locale_check" CHECK ("care"."new_patient_alerts"."locale" in ('fr', 'en', 'de', 'es', 'it'))
);
--> statement-breakpoint
CREATE TABLE "care"."new_patient_alert_pages" (
	"recipient_id" uuid NOT NULL,
	"practitioner_id" integer NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "new_patient_alert_pages_recipient_id_practitioner_id_pk" PRIMARY KEY("recipient_id","practitioner_id")
);
--> statement-breakpoint
CREATE TABLE "care"."new_patient_openings" (
	"practitioner_id" integer NOT NULL,
	"site_id" integer NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	CONSTRAINT "new_patient_openings_practitioner_id_site_id_pk" PRIMARY KEY("practitioner_id","site_id")
);
--> statement-breakpoint
ALTER TABLE "care"."new_patient_alerts" ADD CONSTRAINT "new_patient_alerts_recipient_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "care"."new_patient_alert_recipients"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."new_patient_alerts" ADD CONSTRAINT "new_patient_alerts_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "directory"."places"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."new_patient_alert_pages" ADD CONSTRAINT "new_patient_alert_pages_recipient_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "care"."new_patient_alert_recipients"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."new_patient_alert_pages" ADD CONSTRAINT "new_patient_alert_pages_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."new_patient_openings" ADD CONSTRAINT "new_patient_openings_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."new_patient_openings" ADD CONSTRAINT "new_patient_openings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "directory"."sites"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "new_patient_alert_recipients_email_uq" ON "care"."new_patient_alert_recipients" USING btree ("email_bidx");
--> statement-breakpoint
CREATE UNIQUE INDEX "new_patient_alerts_asked_uq" ON "care"."new_patient_alerts" USING btree ("recipient_id","listing_slug","place_id");
--> statement-breakpoint
CREATE INDEX "new_patient_alerts_place_idx" ON "care"."new_patient_alerts" USING btree ("place_id");
--> statement-breakpoint
CREATE INDEX "new_patient_alerts_listing_idx" ON "care"."new_patient_alerts" USING btree ("listing_slug") WHERE "care"."new_patient_alerts"."status" = 'active';
--> statement-breakpoint
CREATE INDEX "new_patient_alerts_confirmed_idx" ON "care"."new_patient_alerts" USING btree ("confirmed_at") WHERE "care"."new_patient_alerts"."status" = 'active';
--> statement-breakpoint
CREATE INDEX "new_patient_alerts_unconfirmed_idx" ON "care"."new_patient_alerts" USING btree ("created_at") WHERE "care"."new_patient_alerts"."status" = 'unconfirmed';
--> statement-breakpoint
CREATE INDEX "new_patient_alert_pages_practitioner_idx" ON "care"."new_patient_alert_pages" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "new_patient_openings_site_idx" ON "care"."new_patient_openings" USING btree ("site_id");
--> statement-breakpoint
CREATE INDEX "new_patient_openings_opened_idx" ON "care"."new_patient_openings" USING btree ("opened_at");
--> statement-breakpoint

-- The default privileges of 0004 open new tables to both roles: stated, then withdrawn.
REVOKE ALL ON care.new_patient_alert_recipients, care.new_patient_alerts, care.new_patient_alert_pages, care.new_patient_openings FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON care.new_patient_alert_recipients, care.new_patient_alerts, care.new_patient_alert_pages, care.new_patient_openings TO apercura_app;
--> statement-breakpoint
RESET lock_timeout;

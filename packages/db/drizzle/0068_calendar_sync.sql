-- External calendars (FEATURE_CALENDAR_SYNC): the link between a bookable calendar and the
-- practitioner's own one, the times it is busy, and the appointments to copy into it.
--
-- - care.calendar_links: the address and the credentials are one ciphertext under the practice's
--   data key; the read-only role sees the state of the reading, never that column.
-- - care.calendar_busy: instants only. No title, place, guest, description nor event identifier.
--   They tell when a practitioner is busy in private life: the app's role alone.
-- - care.calendar_writes: ids and technical state, for the app's role alone.
--
-- Nothing for the import (apercura_etl), as everywhere in `care`. Removing a link, its calendar or
-- an appointment cascades, so practice closure needs no new step.
--
-- Safe on a live database: new, empty tables only. The foreign keys lock care.calendars and
-- care.appointments against writes for an instant; each statement waits at most 5 seconds for a
-- lock, then the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."calendar_busy" (
	"link_id" uuid NOT NULL,
	"practitioner_id" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calendar_busy_link_id_starts_at_pk" PRIMARY KEY("link_id","starts_at"),
	CONSTRAINT "calendar_busy_times_check" CHECK ("care"."calendar_busy"."ends_at" > "care"."calendar_busy"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "care"."calendar_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"calendar_id" uuid NOT NULL,
	"practitioner_id" integer NOT NULL,
	"provider" text NOT NULL,
	"secret_enc" text NOT NULL,
	"write_enabled" boolean DEFAULT false NOT NULL,
	"write_reason" boolean DEFAULT false NOT NULL,
	"change_tag" text,
	"window_until" timestamp with time zone,
	"unread_events" integer DEFAULT 0 NOT NULL,
	"next_sync_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"failures" integer DEFAULT 0 NOT NULL,
	"failing_since" timestamp with time zone,
	"failure_notified_at" timestamp with time zone,
	"last_error" text,
	"last_synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_links_provider_check" CHECK ("care"."calendar_links"."provider" in ('ics', 'caldav')),
	CONSTRAINT "calendar_links_write_check" CHECK (not "care"."calendar_links"."write_enabled" or "care"."calendar_links"."provider" = 'caldav')
);
--> statement-breakpoint
CREATE TABLE "care"."calendar_writes" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"link_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "calendar_writes_status_check" CHECK ("care"."calendar_writes"."status" in ('pending', 'sent', 'dead'))
);
--> statement-breakpoint
ALTER TABLE "care"."calendar_busy" ADD CONSTRAINT "calendar_busy_link_id_calendar_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "care"."calendar_links"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."calendar_links" ADD CONSTRAINT "calendar_links_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."calendar_writes" ADD CONSTRAINT "calendar_writes_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."calendar_writes" ADD CONSTRAINT "calendar_writes_link_id_calendar_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "care"."calendar_links"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "calendar_busy_practitioner_idx" ON "care"."calendar_busy" USING btree ("practitioner_id","ends_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_links_calendar_uq" ON "care"."calendar_links" USING btree ("calendar_id");
--> statement-breakpoint
CREATE INDEX "calendar_links_due_idx" ON "care"."calendar_links" USING btree ("next_sync_at");
--> statement-breakpoint
CREATE INDEX "calendar_links_organization_idx" ON "care"."calendar_links" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "calendar_writes_due_idx" ON "care"."calendar_writes" USING btree ("next_attempt_at") WHERE "care"."calendar_writes"."status" = 'pending';
--> statement-breakpoint
CREATE INDEX "calendar_writes_link_idx" ON "care"."calendar_writes" USING btree ("link_id");
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	care.calendar_links, care.calendar_busy, care.calendar_writes
TO apercura_app;
--> statement-breakpoint
-- The default privileges of 0004 give the read-only role every new table of `care`.
REVOKE ALL ON
	care.calendar_links, care.calendar_busy, care.calendar_writes
FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT (
	id, organization_id, calendar_id, provider, write_enabled, next_sync_at, failures,
	failing_since, last_error, last_synced_at, created_at
) ON care.calendar_links TO apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;

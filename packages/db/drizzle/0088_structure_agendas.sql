-- Agendas hosted by a health centre or a group practice
-- (packages/db/src/schema/structure-agendas.ts).
--
-- 1. care.structure_agendas: which practitioner agreed that a structure runs their agenda there,
--    and which calendar it is. The calendar belongs to the structure's organization like any other.
-- 2. care.calendars: one agenda per practitioner and place becomes one per practitioner, place and
--    organization, because an agenda handed over leaves its past with the organization that held
--    it. At most one of them is open: two organizations never offer the same place at once.
--
-- Nobody is booked twice at the same time across all these agendas: care.appointments_no_overlap
-- (migration 0009) is on the practitioner, whatever the calendar or the organization, and does not
-- change.
--
-- The new table is the app's: nothing for the import, and for the read-only role the columns that
-- say how many agendas are hosted, never whose.
--
-- Safe on a live database, whatever its calendars hold: the index that goes is unique on
-- (practitioner, place). The same key with the organization added, and the same key on the open
-- calendars only, are both weaker, so no existing row can break them. They are built before it is
-- dropped, in the same transaction: there is no moment without a rule. The table is small (one row
-- per agenda).
-- Each statement waits at most 5 seconds for a lock, then the migration fails and can be run
-- again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."structure_agendas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"structure_id" integer NOT NULL,
	"practitioner_id" integer NOT NULL,
	"calendar_id" uuid,
	"requested_by" text NOT NULL,
	"hand_over" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"next_free_at" timestamp with time zone,
	CONSTRAINT "structure_agendas_requested_by_check" CHECK ("care"."structure_agendas"."requested_by" in ('structure', 'practitioner')),
	CONSTRAINT "structure_agendas_status_check" CHECK ("care"."structure_agendas"."status" in ('requested', 'accepted', 'ending', 'declined') and ("care"."structure_agendas"."status" = 'requested') = ("care"."structure_agendas"."answered_at" is null) and ("care"."structure_agendas"."status" in ('accepted', 'ending')) = ("care"."structure_agendas"."calendar_id" is not null) and ("care"."structure_agendas"."status" = 'ending') = ("care"."structure_agendas"."ended_at" is not null)),
	CONSTRAINT "structure_agendas_pair_check" CHECK ("care"."structure_agendas"."structure_id" <> "care"."structure_agendas"."practitioner_id")
);
--> statement-breakpoint
ALTER TABLE "care"."structure_agendas" ADD CONSTRAINT "structure_agendas_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."structure_agendas" ADD CONSTRAINT "structure_agendas_structure_id_practitioners_id_fk" FOREIGN KEY ("structure_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."structure_agendas" ADD CONSTRAINT "structure_agendas_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "care"."structure_agendas" ADD CONSTRAINT "structure_agendas_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "structure_agendas_pair_uq" ON "care"."structure_agendas" USING btree ("organization_id","practitioner_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "structure_agendas_calendar_uq" ON "care"."structure_agendas" USING btree ("calendar_id");
--> statement-breakpoint
CREATE INDEX "structure_agendas_practitioner_idx" ON "care"."structure_agendas" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "structure_agendas_structure_idx" ON "care"."structure_agendas" USING btree ("structure_id");
--> statement-breakpoint
-- The default privileges of 0004 open new tables to both roles: stated, then narrowed.
REVOKE ALL ON care.structure_agendas FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON care.structure_agendas TO apercura_app;
--> statement-breakpoint
GRANT SELECT (id, status, requested_by, requested_at, answered_at, ended_at)
	ON care.structure_agendas TO apercura_readonly;
--> statement-breakpoint
-- Last, so that bookings wait as little as possible: writes on care.calendars stop at the first
-- index, reads at the DROP, both until the commit that follows at once.
CREATE UNIQUE INDEX "calendars_practitioner_site_org_uq" ON "care"."calendars" USING btree ("practitioner_id","site_id","organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "calendars_open_place_uq" ON "care"."calendars" USING btree ("practitioner_id","site_id") WHERE "care"."calendars"."status" = 'open';
--> statement-breakpoint
DROP INDEX "care"."calendars_practitioner_site_uq";
--> statement-breakpoint

RESET lock_timeout;

-- Rounds of home visits (packages/db/src/schema/home-rounds.ts, docs/home-rounds.md).
--
-- 1. care.home_round_settings: how a calendar counts the travel between two visits. No row means
--    the fixed travel time of today, so nothing changes for an existing practice.
-- 2. care.home_visits: what a round needs of a visit: a keyed hash of the patient's commune, never
--    the commune, and whether the practice may propose another time.
-- 3. care.commune_travel_times: travel times between commune centres, from the routing server of
--    the instance (ROUTING_URL). Nothing about a person or a practice.
--
-- Safe on a live database: three new, empty tables. Their foreign keys lock care.calendars and
-- care.appointments for an instant; each statement waits at most 5 seconds for its lock, then the
-- migration fails and can be run again. Forward-only.
--
-- Grants: the app's tables. Nothing for the import. apercura_readonly reads what is neither
-- secret nor personal: never the hash of the commune.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "care"."commune_travel_times" (
	"from_code" text NOT NULL,
	"to_code" text NOT NULL,
	"seconds" integer,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "commune_travel_times_from_code_to_code_pk" PRIMARY KEY("from_code","to_code"),
	CONSTRAINT "commune_travel_times_seconds_check" CHECK ("care"."commune_travel_times"."seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "care"."home_round_settings" (
	"calendar_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"travel_mode" text DEFAULT 'fixed' NOT NULL,
	"pace" text DEFAULT 'town' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "home_round_settings_mode_check" CHECK ("care"."home_round_settings"."travel_mode" in ('fixed', 'distance')),
	CONSTRAINT "home_round_settings_pace_check" CHECK ("care"."home_round_settings"."pace" in ('town', 'country'))
);
--> statement-breakpoint
CREATE TABLE "care"."home_visits" (
	"appointment_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"commune_bidx" text,
	"movable" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "care"."home_round_settings" ADD CONSTRAINT "home_round_settings_calendar_id_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "care"."calendars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care"."home_visits" ADD CONSTRAINT "home_visits_appointment_id_appointments_id_fk" FOREIGN KEY ("appointment_id") REFERENCES "care"."appointments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commune_travel_times_fetched_idx" ON "care"."commune_travel_times" USING btree ("fetched_at");
--> statement-breakpoint

-- The default privileges of 0004 open new tables to both roles: stated, then narrowed.
REVOKE ALL ON care.home_round_settings, care.home_visits, care.commune_travel_times FROM apercura_etl, apercura_readonly;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON care.home_round_settings, care.home_visits, care.commune_travel_times TO apercura_app;
--> statement-breakpoint
GRANT SELECT ON care.home_round_settings, care.commune_travel_times TO apercura_readonly;
--> statement-breakpoint
GRANT SELECT (appointment_id, organization_id, movable) ON care.home_visits TO apercura_readonly;
--> statement-breakpoint
RESET lock_timeout;

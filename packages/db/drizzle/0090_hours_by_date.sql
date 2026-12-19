-- Opening hours by date (packages/db/src/schema/schedule.ts).
--
-- 1. directory.practitioner_hours_exceptions: special hours of one practitioner at one place on one
--    civil day, or the day closed. Each row hangs on the place's opening hours (composite foreign
--    key, on delete cascade), so whatever deletes those (a page released, the purge of a removed
--    practitioner, a site gone) deletes its exceptions without a change to
--    directory.purge_suppressed_practitioners.
-- 2. directory.practitioner_opening_hours.closes_on_holidays: the place is shown closed on public
--    holidays, the default for every existing row.
-- 3. directory.practitioner_opening_hours.displayed_on: the day the cached pages last printed their
--    dated view from, for the absences job. Null until it first runs.
--
-- The ranges of the stored week may now carry a `kind`; the jsonb column is checked as an object
-- only, and a week stored without kinds reads as before: no data changes.
--
-- The new table is the app's alone: nothing for the import nor for the read-only role, as the
-- opening hours.
--
-- Safe on a live database: one new, empty table, and two columns added to a small table (one row
-- per place an owner stated hours for), one with a constant default, which takes no rewrite. Each
-- statement waits at most 5 seconds for a lock, then the migration fails and can be run again.
-- Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "directory"."practitioner_hours_exceptions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "directory"."practitioner_hours_exceptions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"practitioner_id" integer NOT NULL,
	"site_id" integer NOT NULL,
	"day" date NOT NULL,
	"ranges" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practitioner_hours_exceptions_ranges_check" CHECK (jsonb_typeof("directory"."practitioner_hours_exceptions"."ranges") = 'array'),
	CONSTRAINT "practitioner_hours_exceptions_note_check" CHECK (char_length("directory"."practitioner_hours_exceptions"."note") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "directory"."practitioner_opening_hours" ADD COLUMN "closes_on_holidays" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "directory"."practitioner_opening_hours" ADD COLUMN "displayed_on" date;--> statement-breakpoint
ALTER TABLE "directory"."practitioner_hours_exceptions" ADD CONSTRAINT "practitioner_hours_exceptions_opening_hours_fk" FOREIGN KEY ("practitioner_id","site_id") REFERENCES "directory"."practitioner_opening_hours"("practitioner_id","site_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "practitioner_hours_exceptions_day_uq" ON "directory"."practitioner_hours_exceptions" USING btree ("practitioner_id","site_id","day");
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON directory.practitioner_hours_exceptions TO apercura_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE directory.practitioner_hours_exceptions_id_seq TO apercura_app;
--> statement-breakpoint
REVOKE ALL ON directory.practitioner_hours_exceptions FROM apercura_etl, apercura_readonly;

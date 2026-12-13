-- On-duty pharmacies: the slots of each rota of pharmacies on duty ("pharmacies de garde",
-- "διημερεύοντα φαρμακεία"), refreshed every hour by `etl:duty` (packages/etl/src/duty). A table of
-- its own, not columns of `sites` or `practitioners`: the duty changes every hour, and the pages'
-- circuit breakers (packages/etl/src/guards.ts) count the read models' changes, which the duty
-- must never touch.
--
-- One row per slot, in UTC: `starts_at` included, `ends_at` excluded. A source's run replaces its
-- slots that start in its window, in one transaction, and deletes those that ended more than seven
-- days ago (the import's role needs SELECT, INSERT and DELETE, never UPDATE). The app only reads
-- it. Safe on a live database: a new table, nothing existing changes. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

CREATE TABLE "directory"."pharmacy_duty" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "directory"."pharmacy_duty_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"country" text NOT NULL,
	"source" text NOT NULL,
	"source_key" text NOT NULL,
	"practitioner_id" integer,
	"place_id" integer NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"phone_public" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"run_id" integer NOT NULL,
	CONSTRAINT "pharmacy_duty_period_check" CHECK ("directory"."pharmacy_duty"."ends_at" > "directory"."pharmacy_duty"."starts_at"),
	CONSTRAINT "pharmacy_duty_kind_check" CHECK ("directory"."pharmacy_duty"."kind" in ('night', 'weekend', 'holiday', 'day'))
);
--> statement-breakpoint
ALTER TABLE "directory"."pharmacy_duty" ADD CONSTRAINT "pharmacy_duty_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."pharmacy_duty" ADD CONSTRAINT "pharmacy_duty_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "directory"."places"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."pharmacy_duty" ADD CONSTRAINT "pharmacy_duty_run_id_etl_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "directory"."etl_runs"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "pharmacy_duty_source_key_uq" ON "directory"."pharmacy_duty" USING btree ("source","source_key","starts_at");
--> statement-breakpoint
CREATE INDEX "pharmacy_duty_place_time_idx" ON "directory"."pharmacy_duty" USING btree ("country","place_id","starts_at","ends_at");
--> statement-breakpoint
CREATE INDEX "pharmacy_duty_practitioner_idx" ON "directory"."pharmacy_duty" USING btree ("practitioner_id","starts_at");
--> statement-breakpoint

-- The import's role has no default privileges (0004): granted table by table. Its sequence for the
-- identity column; nothing else of the schema changes.
GRANT SELECT, INSERT, DELETE ON directory.pharmacy_duty TO apercura_etl;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE directory.pharmacy_duty_id_seq TO apercura_etl;
--> statement-breakpoint

-- The app reads the slots and never writes them: its default privileges (0004) are narrowed to
-- SELECT. The read-only role keeps its default SELECT.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON directory.pharmacy_duty FROM apercura_app;
--> statement-breakpoint

RESET lock_timeout;

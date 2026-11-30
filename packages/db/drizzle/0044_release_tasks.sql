-- Release tasks (#263): the one-off data operations a deploy needs (a forced re-import, a
-- market's first import, the places' other names), listed in packages/etl/src/release-tasks.ts
-- and run once, in order, by `etl:release-tasks` from the scheduler. One row per attempt: a task
-- is done once an attempt succeeded, was skipped or was blocked beyond its bound; a failed or
-- interrupted attempt is retried by the next run, three attempts at most.
--
-- Written by the import's role only (`apercura_etl`, which runs the tasks); `apercura_readonly`
-- reads it through its default privileges (0004). Safe on a live database: a new table, nothing
-- existing changes. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

CREATE TABLE "directory"."release_task_runs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "directory"."release_task_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"task_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"status" text NOT NULL,
	"command" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"exit_code" integer,
	"etl_run_id" integer,
	"approved_run_id" integer,
	"detail" text,
	CONSTRAINT "release_task_runs_status_check" CHECK ("directory"."release_task_runs"."status" in ('running', 'succeeded', 'failed', 'blocked', 'skipped', 'interrupted'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "release_task_runs_task_attempt_uq" ON "directory"."release_task_runs" USING btree ("task_id","attempt");
--> statement-breakpoint

-- As every directory table (0004): out of the app's reach, written by the import's role.
REVOKE ALL ON directory.release_task_runs FROM apercura_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON directory.release_task_runs TO apercura_etl;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE directory.release_task_runs_id_seq TO apercura_etl;
--> statement-breakpoint

RESET lock_timeout;

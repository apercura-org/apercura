-- The directory's files given back as open data (FEATURE_OPEN_DATA, docs/open-data.md): one row per
-- monthly edition, which says whether it may be downloaded and what its files hold. The files
-- themselves are in the object storage.
--
-- Nothing personal and nothing secret: the read-only role may read it. Nothing for the import.
--
-- Safe on a live database: one new, empty table, and a partial index over the few pages withheld
-- while an objection is checked: writes to the practitioners wait while the table is read once.
-- Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "directory"."open_data_editions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "directory"."open_data_editions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"country" text NOT NULL,
	"edition" text NOT NULL,
	"status" text DEFAULT 'building' NOT NULL,
	"row_count" integer,
	"source_date" date,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"excluded" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "open_data_editions_edition_check" CHECK ("directory"."open_data_editions"."edition" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "open_data_editions_status_check" CHECK ("directory"."open_data_editions"."status" in ('building', 'published', 'failed')),
	CONSTRAINT "open_data_editions_files_check" CHECK (jsonb_typeof("directory"."open_data_editions"."files") = 'array'),
	CONSTRAINT "open_data_editions_published_check" CHECK (case when "directory"."open_data_editions"."status" = 'published' then num_nonnulls("directory"."open_data_editions"."row_count", "directory"."open_data_editions"."source_date", "directory"."open_data_editions"."excluded", "directory"."open_data_editions"."published_at") = 4 else "directory"."open_data_editions"."published_at" is null end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "open_data_editions_uq" ON "directory"."open_data_editions" USING btree ("country","edition");
--> statement-breakpoint
CREATE INDEX "practitioners_withheld_idx" ON "directory"."practitioners" USING btree ("country","id_scheme","national_id") WHERE "directory"."practitioners"."withheld_at" IS NOT NULL;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON directory.open_data_editions TO apercura_app;
--> statement-breakpoint
GRANT SELECT ON directory.open_data_editions TO apercura_readonly;
--> statement-breakpoint
REVOKE ALL ON directory.open_data_editions FROM apercura_etl;
--> statement-breakpoint

RESET lock_timeout;

-- Collaborations, associations and practices to take over (FEATURE_OPENINGS, docs/openings.md): what
-- a practice looks for in the long term, and the answers of other practitioners.
--
-- - opening_answers.message_enc is ciphertext under the platform key; withdrawing an answer nulls it,
--   and a check holds the two together.
-- - Every foreign key cascades or is set to null, so nothing here blocks a deletion, the purge of a
--   removed practitioner included. Only the app's role is granted anything, as in 0062.
--
-- Safe on a live database: two new tables. Their foreign keys lock the referenced tables for an
-- instant; each statement waits at most 5 seconds for a lock, then the migration fails and can be
-- run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."opening_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opening_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"practitioner_id" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"message_enc" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "opening_answers_status_check" CHECK ("locum"."opening_answers"."status" in ('pending', 'accepted', 'declined', 'withdrawn', 'closed')),
	CONSTRAINT "opening_answers_decided_check" CHECK (("locum"."opening_answers"."status" = 'pending') = ("locum"."opening_answers"."decided_at" is null)),
	CONSTRAINT "opening_answers_message_check" CHECK (("locum"."opening_answers"."status" = 'withdrawn') = ("locum"."opening_answers"."message_enc" is null))
);
--> statement-breakpoint
CREATE TABLE "locum"."openings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"practitioner_id" integer NOT NULL,
	"site_id" integer,
	"kind" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"profession_code" text NOT NULL,
	"listing_slug" text NOT NULL,
	"available_from" date,
	"available_month" boolean DEFAULT false NOT NULL,
	"days_per_week" numeric(2, 1),
	"description" text,
	"software" text,
	"secretariat" boolean,
	"home_visits" boolean,
	"monthly_fee_cents" integer,
	"fee_percent" numeric(5, 2),
	"is_public" boolean DEFAULT false NOT NULL,
	"show_name" boolean NOT NULL,
	"published_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"reminded_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openings_kind_check" CHECK ("locum"."openings"."kind" in ('collaboration', 'assistant', 'association', 'succession', 'premises')),
	CONSTRAINT "openings_status_check" CHECK ("locum"."openings"."status" in ('draft', 'published', 'filled', 'withdrawn')),
	CONSTRAINT "openings_published_check" CHECK ("locum"."openings"."status" not in ('published', 'filled') or num_nonnulls("locum"."openings"."published_at", "locum"."openings"."confirmed_at") = 2),
	CONSTRAINT "openings_ended_check" CHECK (("locum"."openings"."status" in ('filled', 'withdrawn')) = ("locum"."openings"."ended_at" is not null)),
	CONSTRAINT "openings_available_month_check" CHECK (not "locum"."openings"."available_month" or ("locum"."openings"."available_from" is not null and extract(day from "locum"."openings"."available_from") = 1)),
	CONSTRAINT "openings_days_check" CHECK ("locum"."openings"."days_per_week" between 0.5 and 7),
	CONSTRAINT "openings_description_check" CHECK (char_length("locum"."openings"."description") <= 2000),
	CONSTRAINT "openings_software_check" CHECK (char_length("locum"."openings"."software") <= 80),
	CONSTRAINT "openings_monthly_fee_check" CHECK ("locum"."openings"."monthly_fee_cents" between 1 and 10000000),
	CONSTRAINT "openings_fee_percent_check" CHECK ("locum"."openings"."fee_percent" between 0 and 100),
	CONSTRAINT "openings_costs_check" CHECK (num_nonnulls("locum"."openings"."monthly_fee_cents", "locum"."openings"."fee_percent") <= case when "locum"."openings"."kind" = 'succession' then 0 else 1 end),
	CONSTRAINT "openings_name_check" CHECK ("locum"."openings"."kind" = 'succession' or "locum"."openings"."show_name")
);
--> statement-breakpoint
ALTER TABLE "locum"."opening_answers" ADD CONSTRAINT "opening_answers_opening_id_openings_id_fk" FOREIGN KEY ("opening_id") REFERENCES "locum"."openings"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."opening_answers" ADD CONSTRAINT "opening_answers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."opening_answers" ADD CONSTRAINT "opening_answers_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."openings" ADD CONSTRAINT "openings_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."openings" ADD CONSTRAINT "openings_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."openings" ADD CONSTRAINT "openings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "directory"."sites"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "opening_answers_person_uq" ON "locum"."opening_answers" USING btree ("opening_id","user_id");
--> statement-breakpoint
CREATE INDEX "opening_answers_user_idx" ON "locum"."opening_answers" USING btree ("user_id","created_at");
--> statement-breakpoint
CREATE INDEX "opening_answers_practitioner_idx" ON "locum"."opening_answers" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "openings_organization_idx" ON "locum"."openings" USING btree ("organization_id","created_at");
--> statement-breakpoint
CREATE INDEX "openings_practitioner_idx" ON "locum"."openings" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "openings_site_idx" ON "locum"."openings" USING btree ("site_id");
--> statement-breakpoint
CREATE INDEX "openings_published_idx" ON "locum"."openings" USING btree ("profession_code","published_at") WHERE "locum"."openings"."status" = 'published';
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON locum.openings, locum.opening_answers TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;

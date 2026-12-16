-- Matching, alerts, availability, direct proposals and favourites for the replacements between
-- practitioners (FEATURE_LOCUM, docs/locum.md).
--
-- - A locum's days are stored only where they said they can work: no row means unknown.
-- - mission_matches is computed by the job and disposable; mission_alerts remembers what a person
--   was told, so that computing the matches again never tells them twice.
-- - Favourites are private to the side that keeps them. They hold two keys and a date, no note.
-- - Every new table cascades with the profile, the mission or the practice, so nothing here blocks
--   a deletion. Only the app's role is granted anything, as in 0062.
--
-- Safe on a live database: the new columns have constant defaults (no rewrite) and the two partial
-- indexes are on tables of the same module, small by nature. Existing profiles and open missions
-- start unmatched: the first run of the job goes through them. Each statement waits at most 5
-- seconds for a lock, then the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."availability" (
	"profile_id" uuid NOT NULL,
	"date" date NOT NULL,
	"part" text NOT NULL,
	CONSTRAINT "availability_pk" PRIMARY KEY("profile_id","date"),
	CONSTRAINT "availability_part_check" CHECK ("locum"."availability"."part" in ('full', 'morning', 'afternoon'))
);
--> statement-breakpoint
CREATE TABLE "locum"."favourite_locums" (
	"organization_id" text NOT NULL,
	"profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favourite_locums_pk" PRIMARY KEY("organization_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "locum"."favourite_practices" (
	"profile_id" uuid NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favourite_practices_pk" PRIMARY KEY("profile_id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "locum"."mission_alerts" (
	"mission_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"terms_revision" integer NOT NULL,
	"alerted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_alerts_pk" PRIMARY KEY("mission_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "locum"."mission_matches" (
	"mission_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"meters" integer NOT NULL,
	"fitting_days" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_matches_pk" PRIMARY KEY("mission_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "locum"."proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposals_status_check" CHECK ("locum"."proposals"."status" in ('pending', 'accepted', 'declined', 'closed')),
	CONSTRAINT "proposals_reason_check" CHECK ("locum"."proposals"."reason" in ('expired', 'filled', 'mission_cancelled', 'engagement_cancelled')),
	CONSTRAINT "proposals_closed_check" CHECK (("locum"."proposals"."status" = 'closed') = ("locum"."proposals"."reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "locum"."missions" ADD COLUMN "matched_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD COLUMN "findable" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD COLUMN "matched_revision" integer;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD COLUMN "digested_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "locum"."availability" ADD CONSTRAINT "availability_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."favourite_locums" ADD CONSTRAINT "favourite_locums_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."favourite_locums" ADD CONSTRAINT "favourite_locums_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."favourite_practices" ADD CONSTRAINT "favourite_practices_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."favourite_practices" ADD CONSTRAINT "favourite_practices_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."mission_alerts" ADD CONSTRAINT "mission_alerts_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "locum"."missions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."mission_alerts" ADD CONSTRAINT "mission_alerts_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."mission_matches" ADD CONSTRAINT "mission_matches_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "locum"."missions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."mission_matches" ADD CONSTRAINT "mission_matches_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."proposals" ADD CONSTRAINT "proposals_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "locum"."missions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."proposals" ADD CONSTRAINT "proposals_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "availability_date_idx" ON "locum"."availability" USING btree ("date");
--> statement-breakpoint
CREATE INDEX "favourite_locums_profile_idx" ON "locum"."favourite_locums" USING btree ("profile_id");
--> statement-breakpoint
CREATE INDEX "favourite_practices_organization_idx" ON "locum"."favourite_practices" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "mission_alerts_profile_idx" ON "locum"."mission_alerts" USING btree ("profile_id");
--> statement-breakpoint
CREATE INDEX "mission_matches_profile_idx" ON "locum"."mission_matches" USING btree ("profile_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_one_live_uq" ON "locum"."proposals" USING btree ("profile_id","mission_id") WHERE "locum"."proposals"."status" in ('pending', 'accepted');
--> statement-breakpoint
CREATE INDEX "proposals_mission_idx" ON "locum"."proposals" USING btree ("mission_id","created_at");
--> statement-breakpoint
CREATE INDEX "proposals_expires_at_idx" ON "locum"."proposals" USING btree ("expires_at") WHERE "locum"."proposals"."status" = 'pending';
--> statement-breakpoint
CREATE INDEX "missions_matched_at_idx" ON "locum"."missions" USING btree ("matched_at" NULLS FIRST) WHERE "locum"."missions"."status" = 'open';
--> statement-breakpoint
CREATE INDEX "profiles_unmatched_idx" ON "locum"."profiles" USING btree ("id") WHERE "locum"."profiles"."matched_revision" is distinct from "locum"."profiles"."revision";
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	locum.availability, locum.mission_matches, locum.mission_alerts, locum.proposals,
	locum.favourite_locums, locum.favourite_practices
TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;

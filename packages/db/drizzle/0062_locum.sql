-- Replacements between practitioners (FEATURE_LOCUM, docs/locum.md): a new schema, `locum`, with
-- the locum profiles, the missions practices offer, the applications and the engagements.
--
-- - No patient data, in any table. Only the app's role is granted anything: the schema is not one
--   of those the default privileges (0004) cover, so the import, the read-only role and the jobs'
--   role reach nothing here without a grant, and get none.
-- - Nothing here blocks a deletion in `directory`: the keys to practitioners, sites, places and
--   organizations cascade or are set to null, so directory.purge_suppressed_practitioners() and
--   the closure of a practice go through. An engagement keeps its copied names and terms.
-- - engagement_days_no_overlap: one person never holds two live engagements on the same half-day,
--   whatever the app does. btree_gist (0000) gives the equality on the uuid.
--
-- Safe on a live database: new, empty tables only. The foreign keys lock the referenced tables
-- against writes for an instant; each statement waits at most 5 seconds for a lock, then the
-- migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE SCHEMA "locum";
--> statement-breakpoint
CREATE TABLE "locum"."applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"terms_revision" integer NOT NULL,
	"message" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applications_status_check" CHECK ("locum"."applications"."status" in ('pending', 'accepted', 'rejected', 'withdrawn')),
	CONSTRAINT "applications_reason_check" CHECK ("locum"."applications"."reason" in ('declined', 'filled', 'mission_cancelled', 'mission_expired', 'engagement_cancelled')),
	CONSTRAINT "applications_message_check" CHECK (char_length("locum"."applications"."message") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "locum"."engagement_days" (
	"engagement_id" uuid NOT NULL,
	"date" date NOT NULL,
	"part" text NOT NULL,
	"profile_id" uuid,
	"live" boolean DEFAULT true NOT NULL,
	"slot" int4range GENERATED ALWAYS AS (int4range((date - '1970-01-01'::date) * 2 + case when part = 'afternoon' then 1 else 0 end, (date - '1970-01-01'::date) * 2 + case when part = 'morning' then 1 else 2 end)) STORED NOT NULL,
	CONSTRAINT "engagement_days_pk" PRIMARY KEY("engagement_id","date"),
	CONSTRAINT "engagement_days_part_check" CHECK ("locum"."engagement_days"."part" in ('full', 'morning', 'afternoon'))
);
--> statement-breakpoint
CREATE TABLE "locum"."engagements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid,
	"organization_id" text,
	"profile_id" uuid,
	"locum_name" text NOT NULL,
	"replaced_name" text NOT NULL,
	"organization_name" text NOT NULL,
	"site_name" text,
	"address_line" text,
	"postcode" text,
	"town" text,
	"profession_code" text NOT NULL,
	"listing_slug" text NOT NULL,
	"title" text,
	"description" text,
	"retrocession_percent" numeric(5, 2),
	"daily_minimum_cents" integer,
	"software" text,
	"patients_per_day" smallint,
	"home_visits" boolean,
	"secretariat" boolean,
	"housing" boolean,
	"on_call" boolean,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"time_zone" text NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancel_cause" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engagements_status_check" CHECK ("locum"."engagements"."status" in ('confirmed', 'completed', 'cancelled')),
	CONSTRAINT "engagements_cancelled_by_check" CHECK ("locum"."engagements"."cancelled_by" in ('practice', 'locum')),
	CONSTRAINT "engagements_cancel_cause_check" CHECK ("locum"."engagements"."cancel_cause" in ('requested', 'account_closed', 'practice_closed', 'page_transferred')),
	CONSTRAINT "engagements_cancelled_check" CHECK (("locum"."engagements"."status" = 'cancelled') = ("locum"."engagements"."cancelled_at" is not null and "locum"."engagements"."cancelled_by" is not null and "locum"."engagements"."cancel_cause" is not null)),
	CONSTRAINT "engagements_cancel_reason_check" CHECK (char_length("locum"."engagements"."cancel_reason") <= 300)
);
--> statement-breakpoint
CREATE TABLE "locum"."mission_days" (
	"mission_id" uuid NOT NULL,
	"date" date NOT NULL,
	"part" text NOT NULL,
	CONSTRAINT "mission_days_pk" PRIMARY KEY("mission_id","date"),
	CONSTRAINT "mission_days_part_check" CHECK ("locum"."mission_days"."part" in ('full', 'morning', 'afternoon'))
);
--> statement-breakpoint
CREATE TABLE "locum"."missions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"practitioner_id" integer,
	"site_id" integer,
	"profession_code" text NOT NULL,
	"listing_slug" text NOT NULL,
	"title" text,
	"description" text,
	"retrocession_percent" numeric(5, 2),
	"daily_minimum_cents" integer,
	"software" text,
	"patients_per_day" smallint,
	"home_visits" boolean,
	"secretariat" boolean,
	"housing" boolean,
	"on_call" boolean,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"time_zone" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"terms_revision" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "missions_status_check" CHECK ("locum"."missions"."status" in ('draft', 'open', 'filled', 'cancelled', 'expired')),
	CONSTRAINT "missions_days_check" CHECK ("locum"."missions"."starts_on" <= "locum"."missions"."ends_on"),
	CONSTRAINT "missions_description_check" CHECK (char_length("locum"."missions"."description") <= 2000),
	CONSTRAINT "missions_rate_check" CHECK (num_nonnulls("locum"."missions"."retrocession_percent", "locum"."missions"."daily_minimum_cents") >= 1),
	CONSTRAINT "missions_retrocession_check" CHECK ("locum"."missions"."retrocession_percent" between 0 and 100),
	CONSTRAINT "missions_daily_minimum_check" CHECK ("locum"."missions"."daily_minimum_cents" between 1 and 1000000)
);
--> statement-breakpoint
CREATE TABLE "locum"."profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"practitioner_id" integer NOT NULL,
	"base_place_id" integer,
	"travel_radius_km" smallint DEFAULT 50 NOT NULL,
	"software" text[] DEFAULT '{}'::text[] NOT NULL,
	"phone" text,
	"presentation" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_radius_check" CHECK ("locum"."profiles"."travel_radius_km" between 1 and 500),
	CONSTRAINT "profiles_software_check" CHECK (cardinality("locum"."profiles"."software") <= 10),
	CONSTRAINT "profiles_presentation_check" CHECK (char_length("locum"."profiles"."presentation") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "locum"."applications" ADD CONSTRAINT "applications_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "locum"."missions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."applications" ADD CONSTRAINT "applications_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."engagement_days" ADD CONSTRAINT "engagement_days_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."engagement_days" ADD CONSTRAINT "engagement_days_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD CONSTRAINT "engagements_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "locum"."missions"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD CONSTRAINT "engagements_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD CONSTRAINT "engagements_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."mission_days" ADD CONSTRAINT "mission_days_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "locum"."missions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."missions" ADD CONSTRAINT "missions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."missions" ADD CONSTRAINT "missions_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."missions" ADD CONSTRAINT "missions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "directory"."sites"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD CONSTRAINT "profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD CONSTRAINT "profiles_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD CONSTRAINT "profiles_base_place_id_places_id_fk" FOREIGN KEY ("base_place_id") REFERENCES "directory"."places"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "applications_one_live_uq" ON "locum"."applications" USING btree ("profile_id","mission_id") WHERE "locum"."applications"."status" in ('pending', 'accepted');
--> statement-breakpoint
CREATE INDEX "applications_mission_idx" ON "locum"."applications" USING btree ("mission_id");
--> statement-breakpoint
CREATE INDEX "engagement_days_profile_idx" ON "locum"."engagement_days" USING btree ("profile_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "engagements_one_per_mission_uq" ON "locum"."engagements" USING btree ("mission_id") WHERE "locum"."engagements"."status" in ('confirmed', 'completed');
--> statement-breakpoint
CREATE INDEX "engagements_organization_idx" ON "locum"."engagements" USING btree ("organization_id","starts_on");
--> statement-breakpoint
CREATE INDEX "engagements_profile_idx" ON "locum"."engagements" USING btree ("profile_id","starts_on");
--> statement-breakpoint
CREATE INDEX "engagements_ends_on_idx" ON "locum"."engagements" USING btree ("ends_on");
--> statement-breakpoint
CREATE INDEX "missions_organization_idx" ON "locum"."missions" USING btree ("organization_id","starts_on");
--> statement-breakpoint
CREATE INDEX "missions_practitioner_idx" ON "locum"."missions" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "missions_site_idx" ON "locum"."missions" USING btree ("site_id");
--> statement-breakpoint
CREATE INDEX "missions_open_idx" ON "locum"."missions" USING btree ("profession_code","starts_on","id") WHERE "locum"."missions"."status" = 'open';
--> statement-breakpoint
CREATE INDEX "missions_ends_on_idx" ON "locum"."missions" USING btree ("ends_on");
--> statement-breakpoint
CREATE UNIQUE INDEX "profiles_user_uq" ON "locum"."profiles" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "profiles_practitioner_idx" ON "locum"."profiles" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "profiles_base_place_idx" ON "locum"."profiles" USING btree ("base_place_id");
--> statement-breakpoint

-- Half-open half-day slots: a morning and the same day's afternoon do not overlap. A row whose
-- locum deleted their account (profile_id null) never conflicts.
ALTER TABLE "locum"."engagement_days" ADD CONSTRAINT "engagement_days_no_overlap"
	EXCLUDE USING gist ("profile_id" WITH =, "slot" WITH &&) WHERE ("live");
--> statement-breakpoint

GRANT USAGE ON SCHEMA locum TO apercura_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
	locum.profiles, locum.missions, locum.mission_days, locum.applications, locum.engagements,
	locum.engagement_days
TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;

-- Students who hold a replacement licence (FEATURE_LOCUM, docs/locum.md).
--
-- - locum.student_licences: what the person typed and what an administrator decided, with the
--   object key of the document (a platform-key ciphertext in the object storage). One pending and
--   one approved at most per person, so two requests or two decisions at once cannot both pass.
-- - locum.profiles.practitioner_id becomes nullable: a student has no page. `via` says which of the
--   two ways a profile stands on, and profiles_standing_check ties it to the page: null for a
--   student and for nobody else, so no profile of a page can lose it silently.
-- - locum.billing_details: a student has no practice either, their details belong to the profile.
-- - locum.engagements copies the licence of the day, like the names; locum.missions says whether the
--   practice accepts students (yes unless it says no).
-- - Only the app's role is granted anything on the new table, as in 0062: names, a licence and the
--   reason of a refusal are no business of the read-only role.
--
-- Safe on a live database. The new table is empty. A column added with a constant default rewrites
-- nothing, and dropping a NOT NULL reads nothing. Each check is read once under its lock, on short
-- tables, and holds for every row there: the version still running writes profiles with a page
-- (`via` takes its default), billing details with an organization and engagements without a licence.
-- It reads a profile through its page, so a student's is simply absent for it. Each statement waits
-- at most 5 seconds for a lock, then the migration fails and can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."student_licences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"profession_code" text NOT NULL,
	"listing_slug" text NOT NULL,
	"council_code" text NOT NULL,
	"expires_on" date NOT NULL,
	"rpps" text,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"purge_after" timestamp with time zone,
	"purged_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"reason" text,
	"approved_at" timestamp with time zone,
	"council_channel" text,
	"council_confirmed_on" date,
	"ended_at" timestamp with time zone,
	"reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_licences_status_check" CHECK ("locum"."student_licences"."status" in ('pending', 'approved', 'refused', 'withdrawn', 'revoked', 'replaced', 'expired')),
	CONSTRAINT "student_licences_profession_check" CHECK ("locum"."student_licences"."profession_code" in ('10', '40', '50')),
	CONSTRAINT "student_licences_rpps_check" CHECK ("locum"."student_licences"."rpps" ~ '^[0-9]{11}$'),
	CONSTRAINT "student_licences_reason_check" CHECK (char_length("locum"."student_licences"."reason") <= 1000),
	CONSTRAINT "student_licences_channel_check" CHECK ("locum"."student_licences"."council_channel" in ('phone', 'email', 'letter', 'online')),
	CONSTRAINT "student_licences_decided_check" CHECK (("locum"."student_licences"."status" in ('pending', 'withdrawn')) = ("locum"."student_licences"."decided_at" is null)),
	CONSTRAINT "student_licences_approved_check" CHECK (("locum"."student_licences"."status" in ('approved', 'revoked', 'replaced', 'expired')) = (num_nonnulls("locum"."student_licences"."approved_at", "locum"."student_licences"."council_channel", "locum"."student_licences"."council_confirmed_on") = 3)),
	CONSTRAINT "student_licences_ended_check" CHECK (("locum"."student_licences"."status" in ('revoked', 'replaced', 'expired')) = ("locum"."student_licences"."ended_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "directory"."admin_alerts" DROP CONSTRAINT "admin_alerts_kind_check";
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ALTER COLUMN "practitioner_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."billing_details" ALTER COLUMN "organization_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD COLUMN "student_council_code" text;
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD COLUMN "student_licence_until" date;
--> statement-breakpoint
ALTER TABLE "locum"."missions" ADD COLUMN "accepts_students" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD COLUMN "via" text DEFAULT 'claimed_page' NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."billing_details" ADD COLUMN "profile_id" uuid;
--> statement-breakpoint
ALTER TABLE "locum"."student_licences" ADD CONSTRAINT "student_licences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "student_licences_one_pending_uq" ON "locum"."student_licences" USING btree ("user_id") WHERE "locum"."student_licences"."status" = 'pending';
--> statement-breakpoint
CREATE UNIQUE INDEX "student_licences_one_approved_uq" ON "locum"."student_licences" USING btree ("user_id") WHERE "locum"."student_licences"."status" = 'approved';
--> statement-breakpoint
CREATE INDEX "student_licences_user_idx" ON "locum"."student_licences" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "student_licences_live_idx" ON "locum"."student_licences" USING btree ("status","expires_on") WHERE "locum"."student_licences"."status" in ('pending', 'approved');
--> statement-breakpoint
CREATE INDEX "student_licences_purge_idx" ON "locum"."student_licences" USING btree ("purge_after") WHERE "locum"."student_licences"."purged_at" is null and "locum"."student_licences"."purge_after" is not null;
--> statement-breakpoint
ALTER TABLE "locum"."billing_details" ADD CONSTRAINT "billing_details_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "locum"."profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "billing_details_profile_uq" ON "locum"."billing_details" USING btree ("profile_id");
--> statement-breakpoint
ALTER TABLE "directory"."admin_alerts" ADD CONSTRAINT "admin_alerts_kind_check" CHECK ("directory"."admin_alerts"."kind" in ('claims', 'contact_requests', 'licences'));
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD CONSTRAINT "engagements_student_check" CHECK (("locum"."engagements"."student_council_code" is null) = ("locum"."engagements"."student_licence_until" is null));
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD CONSTRAINT "profiles_via_check" CHECK ("locum"."profiles"."via" in ('claimed_page', 'student_licence'));
--> statement-breakpoint
ALTER TABLE "locum"."profiles" ADD CONSTRAINT "profiles_standing_check" CHECK (("locum"."profiles"."via" = 'claimed_page') = ("locum"."profiles"."practitioner_id" is not null));
--> statement-breakpoint
ALTER TABLE "locum"."billing_details" ADD CONSTRAINT "billing_details_issuer_check" CHECK (num_nonnulls("locum"."billing_details"."organization_id", "locum"."billing_details"."profile_id") = 1);
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON locum.student_licences TO apercura_app;
--> statement-breakpoint
REVOKE ALL ON locum.student_licences FROM apercura_etl, apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;

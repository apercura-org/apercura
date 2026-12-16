-- Handing over during a replacement (FEATURE_LOCUM, docs/locum.md): the locum's temporary access to
-- the replaced practitioner's agenda, the practice's practical notes, and the replacement named with
-- an absence on the public page.
--
-- - agenda_access is a membership with a start and an end, kept apart from directory.member: what
--   reads the members of a practice never meets it, and only the guard knows of it. Its two instants
--   are compared on every request; the job only deletes what is over.
-- - practitioner_absences.engagement_id points to the engagement: the name is read there, with the
--   locum's consent (engagements.name_consent_at), and never copied.
-- - Every foreign key cascades or is set to null, so nothing here blocks a deletion, the purge of a
--   removed practitioner included. Only the app's role is granted anything, as in 0062; the
--   absences keep the grants of 0059.
--
-- Safe on a live database: the new columns are null or have a constant default (no rewrite), and
-- the index and the foreign key on practitioner_absences scan a table of a few rows per claimed
-- page. Each statement waits at most 5 seconds for a lock, then the migration fails and can be run
-- again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "locum"."agenda_access" (
	"engagement_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"practitioner_id" integer NOT NULL,
	"margin_days" smallint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"granted_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agenda_access_margin_check" CHECK ("locum"."agenda_access"."margin_days" between 0 and 7),
	CONSTRAINT "agenda_access_window_check" CHECK ("locum"."agenda_access"."starts_at" < "locum"."agenda_access"."expires_at")
);
--> statement-breakpoint
CREATE TABLE "locum"."handover_sheets" (
	"engagement_id" uuid PRIMARY KEY NOT NULL,
	"software" text,
	"access" text,
	"opening" text,
	"alarm" text,
	"contacts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"waste" text,
	"laundry" text,
	"on_call" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "handover_sheets_contacts_check" CHECK (jsonb_typeof("locum"."handover_sheets"."contacts") = 'array')
);
--> statement-breakpoint
ALTER TABLE "directory"."practitioner_absences" ADD COLUMN "engagement_id" uuid;
--> statement-breakpoint
ALTER TABLE "directory"."practitioner_absences" ADD COLUMN "entered_for_engagement" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "locum"."engagements" ADD COLUMN "name_consent_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "locum"."agenda_access" ADD CONSTRAINT "agenda_access_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."agenda_access" ADD CONSTRAINT "agenda_access_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."agenda_access" ADD CONSTRAINT "agenda_access_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "directory"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."agenda_access" ADD CONSTRAINT "agenda_access_practitioner_id_practitioners_id_fk" FOREIGN KEY ("practitioner_id") REFERENCES "directory"."practitioners"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."agenda_access" ADD CONSTRAINT "agenda_access_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "directory"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "locum"."handover_sheets" ADD CONSTRAINT "handover_sheets_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "agenda_access_user_idx" ON "locum"."agenda_access" USING btree ("user_id","organization_id");
--> statement-breakpoint
CREATE INDEX "agenda_access_organization_idx" ON "locum"."agenda_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "agenda_access_practitioner_idx" ON "locum"."agenda_access" USING btree ("practitioner_id");
--> statement-breakpoint
CREATE INDEX "agenda_access_expires_at_idx" ON "locum"."agenda_access" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "agenda_access_granted_by_idx" ON "locum"."agenda_access" USING btree ("granted_by");
--> statement-breakpoint
ALTER TABLE "directory"."practitioner_absences" ADD CONSTRAINT "practitioner_absences_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "locum"."engagements"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "practitioner_absences_engagement_idx" ON "directory"."practitioner_absences" USING btree ("engagement_id") WHERE "directory"."practitioner_absences"."engagement_id" is not null;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON locum.agenda_access, locum.handover_sheets TO apercura_app;
--> statement-breakpoint

RESET lock_timeout;

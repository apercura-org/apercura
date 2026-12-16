-- Territory pages (FEATURE_TERRITORIES, docs/territories.md): the page a department, an intercommunal
-- body or a CPTS pays for, the places it covers, and its text before and after an administrator read
-- it (packages/db/src/schema/territories.ts).
--
-- In schema directory: the rows are about its places and hold public texts. Every foreign key
-- cascades or is set to null, so nothing here blocks an import, a deletion or the closing of an
-- organization. The tables are the app's alone: nothing for the import, and nothing for the read-only
-- role, as a draft is not public yet.
--
-- Safe on a live database: three new, empty tables. Their foreign keys lock the referenced tables
-- for an instant; each statement waits at most 5 seconds for a lock, then the migration fails and
-- can be run again. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "directory"."territories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"organization_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"introduction" text,
	"logo_key" text,
	"website" text,
	"contact_name" text,
	"contact_email" text,
	"contact_phone" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "territories_slug_uq" UNIQUE("slug"),
	CONSTRAINT "territories_status_check" CHECK ("directory"."territories"."status" in ('draft', 'published', 'suspended')),
	CONSTRAINT "territories_slug_check" CHECK (char_length("directory"."territories"."slug") between 3 and 60 and "directory"."territories"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "territories_texts_check" CHECK (char_length("directory"."territories"."name") between 1 and 100 and char_length("directory"."territories"."introduction") <= 4000),
	CONSTRAINT "territories_published_check" CHECK ("directory"."territories"."status" = 'draft' or "directory"."territories"."published_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "directory"."territory_drafts" (
	"territory_id" uuid PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"introduction" text,
	"logo_key" text,
	"website" text,
	"contact_name" text,
	"contact_email" text,
	"contact_phone" text,
	"reason" text,
	"submitted_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "territory_drafts_status_check" CHECK ("directory"."territory_drafts"."status" in ('draft', 'submitted', 'approved', 'refused')),
	CONSTRAINT "territory_drafts_text_check" CHECK (char_length("directory"."territory_drafts"."introduction") <= 4000),
	CONSTRAINT "territory_drafts_reason_check" CHECK (("directory"."territory_drafts"."status" = 'refused') = ("directory"."territory_drafts"."reason" is not null)),
	CONSTRAINT "territory_drafts_submitted_check" CHECK ("directory"."territory_drafts"."status" <> 'submitted' or "directory"."territory_drafts"."submitted_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "directory"."territory_places" (
	"territory_id" uuid NOT NULL,
	"place_id" integer NOT NULL,
	CONSTRAINT "territory_places_pk" PRIMARY KEY("territory_id","place_id")
);
--> statement-breakpoint
ALTER TABLE "directory"."territories" ADD CONSTRAINT "territories_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "directory"."organization"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."territory_drafts" ADD CONSTRAINT "territory_drafts_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "directory"."territories"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."territory_places" ADD CONSTRAINT "territory_places_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "directory"."territories"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory"."territory_places" ADD CONSTRAINT "territory_places_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "directory"."places"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "territories_organization_idx" ON "directory"."territories" USING btree ("organization_id");
--> statement-breakpoint
CREATE INDEX "territory_places_place_idx" ON "directory"."territory_places" USING btree ("place_id");
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON
	directory.territories, directory.territory_drafts, directory.territory_places
	TO apercura_app;
--> statement-breakpoint
REVOKE ALL ON
	directory.territories, directory.territory_drafts, directory.territory_places
	FROM apercura_etl, apercura_readonly;
--> statement-breakpoint

RESET lock_timeout;

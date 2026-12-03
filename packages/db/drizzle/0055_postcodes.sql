-- Custom migration (#366): the point of each postcode, which "Où ?" searches around.
--
-- A postcode typed in "Où ?" used to name the places its places of care are in (0037), so the
-- search listed a whole city ("More than 20 results in London" for SW1A 1AA), asked which place
-- when several share the code (Slovenia's 1000, Croatia's 10000), or knew nothing of a code no
-- place of care carries (Hamburg's 20144, Warsaw's 00-001). `directory.postcodes` holds one point
-- per postcode of every market, from open data, and the search lists the places of care nearest
-- it, nearest first.
--
-- Written by `etl:postcodes` (GeoNames' postal codes, CC BY 4.0, for every market; Code-Point
-- Open, OGL, for Great Britain's sectors and outward codes), which replaces a market's rows
-- whole and places each code in a place of the market (`place_id`, for the page's heading).
-- Codes are kept in the market's written form, as `parseSearchPostcode` gives them. The text
-- pattern index serves both a code (`=`) and the codes starting with a prefix (`LIKE '00-00%'`),
-- whatever the database's collation.
--
-- Safe on a live database: a new table, empty until the release task `366-postcodes` loads it;
-- until then the search reads postcodes as before. Forward-only.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "directory"."postcodes" (
	"country" text NOT NULL,
	"code" text NOT NULL,
	"name" text,
	"location" geography(Point, 4326) NOT NULL,
	"place_id" integer,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "postcodes_country_code_pk" PRIMARY KEY("country","code")
);
--> statement-breakpoint
ALTER TABLE "directory"."postcodes" ADD CONSTRAINT "postcodes_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "directory"."places"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "postcodes_code_prefix_idx" ON "directory"."postcodes" USING btree ("country","code" text_pattern_ops);--> statement-breakpoint
-- A place's removal sets its postcodes' `place_id` to null: without an index, a full scan each.
CREATE INDEX "postcodes_place_idx" ON "directory"."postcodes" USING btree ("place_id");
--> statement-breakpoint

REVOKE ALL ON directory.postcodes FROM apercura_app;--> statement-breakpoint
GRANT SELECT ON directory.postcodes TO apercura_app, apercura_readonly;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON directory.postcodes TO apercura_etl;

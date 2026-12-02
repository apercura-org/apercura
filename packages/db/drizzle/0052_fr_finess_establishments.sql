-- France (#323): the FINESS+ establishments patients visit or contact (pharmacies, EHPAD,
-- laboratories, health centres, hospitals…) get pages of their own, whether or not a
-- practitioner of the registry works there. Each is a row of `practitioners` under the scheme
-- `FR-FINESS` (the page's subject, listed by its kind) with its own place, a site of source
-- `finess` keyed by the FINESS ET number; the import writes both (0004 grants it every column it
-- needs). This migration only adds what the import reads and writes besides:
--
-- - `stg_finess.address_line`, `address_complement`, `city`: the establishment's address, which
--   only its own place needs (a practitioner's site has the registry's);
-- - `stg_ameli_cds`: Ameli's list of health centres (`liste-cds`, Licence Ouverte), one row per
--   centre and specialty, keyed by FINESS ET, staged as the other Ameli file;
-- - `sites.ameli_specialties`: the listings of the specialties a matched health centre offers.
--
-- No function changes: the read models already list, count and search the new pages as any
-- other market's facilities. New nullable columns and a new table: no rewrite, no long lock.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

CREATE TABLE "directory"."stg_ameli_cds" (
	"line_no" integer NOT NULL,
	"finess_et" text NOT NULL,
	"specialty_code" text,
	"phone" text,
	"postcode" text,
	"type_code" text
);
--> statement-breakpoint
ALTER TABLE "directory"."sites" ADD COLUMN "ameli_specialties" text[];--> statement-breakpoint
ALTER TABLE "directory"."stg_finess" ADD COLUMN "address_line" text;--> statement-breakpoint
ALTER TABLE "directory"."stg_finess" ADD COLUMN "address_complement" text;--> statement-breakpoint
ALTER TABLE "directory"."stg_finess" ADD COLUMN "city" text;--> statement-breakpoint

-- A staging table, truncated and reloaded on every run, as `stg_ameli` (0004).
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, MAINTAIN ON directory.stg_ameli_cds TO apercura_etl;
--> statement-breakpoint

RESET lock_timeout;

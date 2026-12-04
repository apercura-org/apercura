-- Custom migration (#370): France publishes the practitioners the registry places nowhere (no
-- "structure d'exercice") at the practice address the Assurance Maladie's directory (Ameli) gives
-- for them, when the match leaves no doubt (`packages/etl/src/merge-fr-ameli.ts`).
--
-- - `stg_ameli.address_line`, `address_complement`: the Ameli row's street line as people read it
--   (else its lieu-dit; never a postal box) and its complement, written by the loader.
--
-- The address is a site of source `ameli` and the practitioner's activity there an activity of
-- source `ameli`, which the import already writes (0004 grants it the tables and the columns it
-- needs; `activities.ameli_phone` since 0045). No function changes: a page's payload names its
-- activities' source, and the listings, the search and the counts read every activity at a place
-- in a commune. New nullable columns of a staging table: no rewrite, no long lock.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "directory"."stg_ameli" ADD COLUMN "address_line" text;--> statement-breakpoint
ALTER TABLE "directory"."stg_ameli" ADD COLUMN "address_complement" text;--> statement-breakpoint
RESET lock_timeout;

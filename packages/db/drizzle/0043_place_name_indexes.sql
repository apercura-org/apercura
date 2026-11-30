-- Custom migration (#255): the search's place lookups by name use their indexes again.
--
-- Since #239, "Où ?" also names the regions of the markets whose regions have pages ("London",
-- "Lazio"): the lookups filter `kind IN ('commune', 'arrondissement', 'department') OR (kind =
-- 'region' AND …)`. Both name indexes of the places are partial on the three kinds only, and no
-- planner can prove that the OR implies their predicate, so neither was used any more:
--
-- 1. The lookup of a name across the other markets (`matchPlacesAcross`, every unknown place)
--    read every place of the 19 other markets and normalised each name again: about 1 s on a
--    production volume (104,000 places), up to its 1.5 s timeout, after which it found nothing.
-- 2. The suggestions for an unknown place (`suggestPlaces`) read every place of the market, and
--    their estimated cost (in the hundreds of millions) made PostgreSQL compile the query
--    (JIT): 1.5 to 3 s per page.
--
-- Both indexes now cover the regions as well, so the queries' `kind IN (…four kinds…)` implies
-- their predicate. Each is rebuilt under its own name: the rows are the same plus the few
-- regions. Plain CREATE INDEX (the migrations run in a transaction): places are written by the
-- import only, and each build takes seconds on a production volume.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

DROP INDEX IF EXISTS directory.places_name_norm_idx;
--> statement-breakpoint
CREATE INDEX places_name_norm_idx
	ON directory.places (country, directory.text_norm(name))
	WHERE kind IN ('commune', 'arrondissement', 'department', 'region') AND removed_at IS NULL;
--> statement-breakpoint

DROP INDEX IF EXISTS directory.places_name_trgm_idx;
--> statement-breakpoint
CREATE INDEX places_name_trgm_idx ON directory.places
	USING gin (directory.text_norm(name) gin_trgm_ops)
	WHERE kind IN ('commune', 'arrondissement', 'department', 'region') AND removed_at IS NULL;
--> statement-breakpoint

RESET lock_timeout;

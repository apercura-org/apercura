-- The search's lookups by name read only what they may find (#288).
--
-- 1. The names of the search documents: one trigram index for every market meant that a lookup
--    in a small market fetched the candidates of all the others (France's above all) only to
--    drop them: about 22,000 rows read for 434 kept for "maria" in Estonia, 350 ms against 2 ms
--    once the market is a key of the index. The market is a second key, `ARRAY[country]` (a
--    built-in array operator class: no extension to install), and the index covers the pages
--    shown only (`indexable`), as every lookup asks.
-- 2. The initials of a name ("A. Gemelli" for "Agostino Gemelli") are only ever an
--    establishment's: they are looked up among the establishments' documents alone (no first
--    name), never among every person whose name shares a letter and a surname.
-- 3. The places of care without a page of their own that people search by name (a Slovenian
--    health centre, "Zdravstveni dom Tolmin"): the search lists the practitioners who work
--    there.
-- 4. The places whose name carries a qualifier in brackets ("Küsnacht (ZH)", "Buchs (AG)",
--    "Rabat (Gozo)", as the Swiss and Maltese registers name homonyms): found by their name
--    alone, as people type it.
--
-- Plain CREATE INDEX (the migrations run in a transaction): these tables are written by the
-- import only, and each build takes seconds on a production volume.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

DROP INDEX "directory"."search_docs_name_trgm_idx";--> statement-breakpoint
CREATE INDEX "search_docs_name_market_trgm_idx" ON "directory"."search_docs" USING gin ("name_norm" gin_trgm_ops,(ARRAY["country"])) WHERE "directory"."search_docs"."indexable";--> statement-breakpoint
CREATE INDEX "search_docs_facility_name_trgm_idx" ON "directory"."search_docs" USING gin ("name_norm" gin_trgm_ops,(ARRAY["country"])) WHERE "directory"."search_docs"."indexable" AND coalesce("directory"."search_docs"."payload"->>'firstName', '') = '';--> statement-breakpoint

CREATE INDEX sites_practice_name_trgm_idx ON directory.sites
	USING gin (directory.site_name_norm(finess_name, name) gin_trgm_ops)
	WHERE slug IS NULL AND removed_at IS NULL AND kind IN ('health_center', 'hospital');
--> statement-breakpoint

CREATE INDEX places_bracketed_name_idx
	ON directory.places (country, directory.text_norm(regexp_replace(name, '\s*\([^()]*\)\s*$', '')))
	WHERE name ~ '\)\s*$' AND kind IN ('commune', 'arrondissement', 'department', 'region')
		AND removed_at IS NULL;
--> statement-breakpoint

RESET lock_timeout;

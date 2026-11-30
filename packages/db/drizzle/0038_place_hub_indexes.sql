-- Custom migration (#225): the place hubs (`/annuaire/{dept}[/{commune}]`, `/it/elenco/{region}`,
-- `/se/katalog/{county}`…) read only the rows of their place, through indexes.
--
-- 1. landing_pages had no index on place_id: the hub's listings (`WHERE place_id = $1`) and its
--    sub-places (a join on place_id) read the whole table, every market's pages, twice per hub
--    (on a synthetic production volume, 428,000 pages: 24,000 buffers, 190 MB, per query, so
--    seconds on a cold or busy server). This index carries what those queries return, so they
--    become index-only scans of a few rows. The sitemaps' place chunks (`lp.place_id` in a
--    range) and the directory index read it too.
-- 2. The hub's establishments matched `s.place_id = $1 OR <the place's communes>` over every
--    site with a page: no index can serve the OR, so each hub read all of them (24,500 sites
--    and the 75,000 places to join). The query now collects the place's ids first and reads
--    the sites of each through this partial index, which holds only the sites with a page.
--
-- Plain CREATE INDEX (the migrations run in a transaction): both tables are written by the
-- import only, and each build takes seconds on a production volume.

CREATE INDEX IF NOT EXISTS landing_pages_place_idx ON directory.landing_pages
	USING btree (place_id) INCLUDE (practitioner_count, listing_slug, indexable);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS sites_page_place_idx ON directory.sites
	USING btree (place_id) WHERE slug IS NOT NULL AND removed_at IS NULL;

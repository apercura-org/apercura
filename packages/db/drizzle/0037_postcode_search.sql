-- Custom migration (#219): the search's places by name across the markets, and by the postcodes
-- of their places of care.
--
-- 1. "Où ?" by name. matchPlaces() compares the normalised name with `=`, which no index served
--    (the trigram index of 0007 serves `<%`): each lookup read every place of its market and
--    normalised each name again (35,000 in France, 43,000 in the UK), and the redirect ran it in
--    every market, for every search with a place: seconds for any name, 13 to 22 s for the
--    Cyrillic ones. A B-tree on the market and the normalised name answers it in one probe, for
--    one market or all of them (the redirect's one lookup across the other markets).
-- 2. "Où ?" by postcode in the markets whose places carry none (or, in Germany, only the seat's):
--    the postcodes of the places of care placed in them, which every import stores in its
--    market's written form. A B-tree with text_pattern_ops serves both the exact code (`33100`,
--    `411 22`) and an area's prefix (`TR18 %`, `D02 %`).

CREATE INDEX IF NOT EXISTS places_name_norm_idx
	ON directory.places (country, directory.text_norm(name))
	WHERE kind IN ('commune', 'arrondissement', 'department') AND removed_at IS NULL;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS sites_postcode_place_idx ON directory.sites (postcode text_pattern_ops)
	WHERE removed_at IS NULL AND place_id IS NOT NULL AND postcode IS NOT NULL;

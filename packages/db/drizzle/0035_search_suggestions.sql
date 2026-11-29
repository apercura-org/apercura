-- Custom migration (#209): the search's suggestions and the French numbers stored with a trunk 0.
--
-- 1. "Où ?" by postcode prefix. suggestPlaces() matched a typed number with
--    `EXISTS (SELECT 1 FROM unnest(p.postcodes) pc WHERE pc LIKE q || '%')`, OR-ed with the
--    name's trigram match: no index serves the unnest, so a number ("690") read every place of
--    the market and normalised each name (a sequential scan, 146 ms on 35,000 places, against
--    3 ms for a name). The postcodes, as one text with a space before each, get a trigram index
--    (`LIKE '% 690%'`: a postcode starting with 690), and the two conditions become a BitmapOr
--    of the two indexes.
-- 2. "Qui ?" suggests establishments by name: a trigram index on the normalised name of the
--    sites with a public page (a slug), as places_name_trgm_idx (0007) for places.
-- 3. French numbers stored with the trunk 0 after their country code (`+330472000000`, from the
--    FINESS API's `+33 (0)…`): the import now drops it (toE164Fr); the stored rows are repaired
--    here, in the sites and in the practitioner pages' payloads that copy them, and the pages
--    showing them are queued for revalidation (the outbox the import drains, or
--    `bun packages/etl/src/cli.ts etl:outbox`).

-- The postcodes of a place as one text, each after a space: what a postcode prefix is matched in.
CREATE OR REPLACE FUNCTION directory.postcode_words(postcodes text[])
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$
	SELECT ' ' || array_to_string(postcodes, ' ')
$$;
--> statement-breakpoint

-- As text_norm() (0007): executable by the roles that search and write places, not by PUBLIC.
REVOKE EXECUTE ON FUNCTION directory.postcode_words(text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.postcode_words(text[]) TO apercura_app, apercura_etl;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS places_postcodes_trgm_idx ON directory.places
	USING gin (directory.postcode_words(postcodes) gin_trgm_ops)
	WHERE kind IN ('commune', 'arrondissement', 'department') AND removed_at IS NULL;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS sites_name_trgm_idx ON directory.sites
	USING gin (directory.text_norm(name) gin_trgm_ops)
	WHERE slug IS NOT NULL AND removed_at IS NULL;
--> statement-breakpoint

-- The pages showing a repaired number: the establishment's, and every practitioner's practising
-- there (their page and the listings and searches that print the place).
INSERT INTO directory.invalidation_outbox (tag)
SELECT DISTINCT tag FROM (
	SELECT 'site:' || s.id AS tag
	FROM directory.sites s
	WHERE s.phone ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
		OR s.phone2 ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
		OR s.fax ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
	UNION
	SELECT 'practitioner:' || a.practitioner_id
	FROM directory.sites s
	JOIN directory.activities a ON a.site_id = s.id
	WHERE s.phone ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
		OR s.phone2 ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
		OR s.fax ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
	UNION
	SELECT 'practitioner:' || pg.practitioner_id
	FROM directory.practitioner_pages pg
	WHERE pg.payload::text ~ '"\+(33|262|590|594|596)0[0-9]{9}"'
) tags
ON CONFLICT (tag) DO NOTHING;
--> statement-breakpoint

UPDATE directory.sites SET
	phone = regexp_replace(phone, '^\+(33|262|590|594|596)0([0-9]{9})$', '+\1\2'),
	phone2 = regexp_replace(phone2, '^\+(33|262|590|594|596)0([0-9]{9})$', '+\1\2'),
	fax = regexp_replace(fax, '^\+(33|262|590|594|596)0([0-9]{9})$', '+\1\2'),
	updated_at = now()
WHERE phone ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
	OR phone2 ~ '^\+(33|262|590|594|596)0[0-9]{9}$'
	OR fax ~ '^\+(33|262|590|594|596)0[0-9]{9}$';
--> statement-breakpoint

-- The payloads copy the sites' numbers; their hash is the one refresh_practitioner_pages()
-- computes, so the next import finds them unchanged.
UPDATE directory.practitioner_pages pg SET
	payload = repaired.payload,
	content_hash = md5(repaired.payload::text || '|' || pg.indexable::text),
	content_updated_at = now()
FROM (
	SELECT practitioner_id,
		regexp_replace(payload::text, '"\+(33|262|590|594|596)0([0-9]{9})"', '"+\1\2"', 'g')::jsonb
			AS payload
	FROM directory.practitioner_pages
	WHERE payload::text ~ '"\+(33|262|590|594|596)0[0-9]{9}"'
) repaired
WHERE pg.practitioner_id = repaired.practitioner_id;

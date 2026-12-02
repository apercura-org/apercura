-- Custom migration (#343): a renamed Spanish or Italian page takes the slug of its new name (#291),
-- through this function rather than a column grant.
--
-- #291 made `etl:es` and `etl:it` write `practitioners.slug` in their upsert. The import's role
-- may not (0004: "never slug, claim_status, owner_org_id, next_free_at", and the roles test holds
-- it), so in production, where the imports run as `apercura_etl`, every Spanish and Italian
-- import failed with "permission denied for table practitioners" from 1 December 2026: the
-- release tasks `291-es-reimport` and `291-it-reimport` were given up, and the scheduled runs
-- failed too. CI and the integration tests import as the superuser, which hid it.
--
-- The role still gets no slug: it may only ask this function, which runs as its owner, to move
-- the pages of Spain or Italy (the markets whose slugs follow their names) to a new slug that
-- ends with the same key as the old one, so the old URL still resolves and redirects (308). Any
-- other market, French practitioners' own pages included, is refused; a slug that would drop the
-- key is left as it is. Returns the number of pages moved.
CREATE OR REPLACE FUNCTION directory.follow_renamed_slugs(
	p_country text,
	p_ids integer[],
	p_slugs text[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
	v_moved integer;
BEGIN
	IF p_country IS NULL OR p_country NOT IN ('ES', 'IT') THEN
		RAISE EXCEPTION 'slugs follow names in ES and IT only, not %', coalesce(p_country, 'NULL')
			USING ERRCODE = 'insufficient_privilege';
	END IF;
	IF cardinality(p_ids) IS DISTINCT FROM cardinality(p_slugs) THEN
		RAISE EXCEPTION 'follow_renamed_slugs: % ids for % slugs', cardinality(p_ids), cardinality(p_slugs);
	END IF;

	UPDATE directory.practitioners p SET slug = r.slug, updated_at = now()
	FROM unnest(p_ids, p_slugs) AS r (id, slug)
	WHERE p.id = r.id
		AND p.country = p_country
		AND r.slug IS NOT NULL
		AND p.slug IS DISTINCT FROM r.slug
		-- The key the URL ends with (`…-1328013833`, `…-s990012`, or the whole slug without a name).
		AND substring(r.slug FROM '[^-]+$') = substring(p.slug FROM '[^-]+$');
	GET DIAGNOSTICS v_moved = ROW_COUNT;
	RETURN v_moved;
END
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION directory.follow_renamed_slugs(text, integer[], text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION directory.follow_renamed_slugs(text, integer[], text[]) TO apercura_etl;

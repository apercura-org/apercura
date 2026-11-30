-- Custom migration (#224): a Polish establishment is found by its operator's name too.
--
-- A Polish page is an establishment of RPWDL, named as the register names it ("Szpital",
-- "Uniwersyteckie Lecznictwo Szpitalne"); people search the healthcare entity that runs it
-- ("Szpital Powiatowy w Zawierciu", "Szpital Uniwersytecki w Krakowie"). The import stores that
-- name as the establishment's `podmiot` fact (never a natural person's: the parser drops it).
-- refresh_search_docs() now appends it to `search_docs.name_norm`, the normalised text the
-- name search and the "Qui ?" suggestions match (search_docs_name_trgm_idx serves it as
-- before). The name shown comes from the payload and is unchanged.
--
-- The row hash leaves name_norm out, so the upsert also writes a row whose name_norm changed
-- (the hash formula is kept: the rows of the other markets are not rewritten). The Polish rows
-- with an operator are rebuilt here; every import rebuilds them again.

-- Rebuilds search_docs as in 0024, a Polish establishment's name followed by its operator's.
CREATE OR REPLACE FUNCTION directory.refresh_search_docs(p_ids integer[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
	v_written integer;
	v_deleted integer;
BEGIN
	DROP TABLE IF EXISTS pg_temp.refresh_search_sites;
	CREATE TEMP TABLE refresh_search_sites ON COMMIT DROP AS
	SELECT a.practitioner_id, a.id AS activity_id, a.is_primary, a.practice_kind, s.id AS site_id,
		s.name, coalesce(s.geo_address_line, s.address_line) AS address_line, s.postcode, s.location,
		s.place_id, pl.name AS place_name,
		pl.kind AS place_kind, pl.parent_id, d.id AS department_place_id
	FROM directory.activities a
	JOIN directory.practitioners p ON p.id = a.practitioner_id AND p.status = 'active'
	JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
	LEFT JOIN directory.places pl ON pl.id = s.place_id
	LEFT JOIN directory.places d ON d.country = pl.country AND d.kind = 'department'
		AND d.code = pl.department_code
	WHERE a.removed_at IS NULL AND NOT a.hidden
		AND (p_ids IS NULL OR a.practitioner_id = ANY (p_ids));

	DROP TABLE IF EXISTS pg_temp.refresh_search;
	CREATE TEMP TABLE refresh_search ON COMMIT DROP AS
	WITH place_sets AS (
		SELECT practitioner_id, array_agg(DISTINCT x ORDER BY x) AS place_ids
		FROM (
			SELECT practitioner_id, place_id AS x FROM refresh_search_sites
			UNION ALL
			SELECT practitioner_id, parent_id FROM refresh_search_sites WHERE place_kind = 'arrondissement'
			UNION ALL
			SELECT practitioner_id, department_place_id FROM refresh_search_sites
		) places
		WHERE x IS NOT NULL
		GROUP BY practitioner_id
	),
	primary_site AS (
		SELECT DISTINCT ON (practitioner_id) *
		FROM refresh_search_sites
		ORDER BY practitioner_id, is_primary DESC, activity_id
	),
	-- The operating entity of a Polish establishment (its `podmiot` fact), searched with its name.
	operators AS (
		SELECT q.practitioner_id,
			string_agg(DISTINCT directory.name_norm(q.label, NULL), ' ') AS name_norm
		FROM directory.practitioner_qualifications q
		JOIN directory.practitioners p ON p.id = q.practitioner_id
		WHERE p.country = 'PL' AND q.source = 'podmiot' AND q.label IS NOT NULL
			AND (p_ids IS NULL OR q.practitioner_id = ANY (p_ids))
		GROUP BY q.practitioner_id
	)
	SELECT
		p.id AS practitioner_id,
		p.country,
		CASE
			WHEN op.name_norm IS NULL OR op.name_norm = ''
				OR op.name_norm = directory.name_norm(p.last_name, p.first_name)
				THEN directory.name_norm(p.last_name, p.first_name)
			ELSE directory.name_norm(p.last_name, p.first_name) || ' ' || op.name_norm
		END AS name_norm,
		p.listing_slug,
		coalesce(ps.place_ids, '{}'::integer[]) AS place_ids,
		site.location,
		jsonb_build_object(
			'slug', p.slug,
			'titleCode', p.title_code,
			'civilityCode', p.civility_code,
			'firstName', p.first_name,
			'lastName', p.last_name,
			'professionCode', p.profession_code,
			'listingSlug', p.listing_slug,
			'site', CASE WHEN site.site_id IS NULL THEN NULL ELSE jsonb_build_object(
				'id', site.site_id,
				'name', site.name,
				'addressLine', site.address_line,
				'postcode', site.postcode,
				'placeName', site.place_name,
				'practiceKind', site.practice_kind
			) END
		) AS payload,
		p.indexable
	FROM directory.practitioners p
	LEFT JOIN place_sets ps ON ps.practitioner_id = p.id
	LEFT JOIN primary_site site ON site.practitioner_id = p.id
	LEFT JOIN operators op ON op.practitioner_id = p.id
	WHERE p.status = 'active' AND (p_ids IS NULL OR p.id = ANY (p_ids));

	WITH upserted AS (
		INSERT INTO directory.search_docs AS sd (
			practitioner_id, country, name_norm, listing_slug, place_ids, location, payload,
			indexable, content_hash, content_updated_at
		)
		SELECT r.practitioner_id, r.country, r.name_norm, r.listing_slug, r.place_ids, r.location,
			r.payload, r.indexable,
			md5(r.payload::text || '|' || r.indexable::text || '|' || r.place_ids::text || '|'
				|| coalesce(r.location::text, '')),
			now()
		FROM refresh_search r
		ON CONFLICT (practitioner_id) DO UPDATE SET
			country = excluded.country,
			name_norm = excluded.name_norm,
			listing_slug = excluded.listing_slug,
			place_ids = excluded.place_ids,
			location = excluded.location,
			payload = excluded.payload,
			indexable = excluded.indexable,
			content_hash = excluded.content_hash,
			content_updated_at = excluded.content_updated_at
		WHERE sd.content_hash IS DISTINCT FROM excluded.content_hash
			OR sd.country IS DISTINCT FROM excluded.country
			OR sd.name_norm IS DISTINCT FROM excluded.name_norm
		RETURNING 1
	)
	SELECT count(*) INTO v_written FROM upserted;

	DELETE FROM directory.search_docs sd
	WHERE (p_ids IS NULL OR sd.practitioner_id = ANY (p_ids))
		AND NOT EXISTS (SELECT 1 FROM refresh_search r WHERE r.practitioner_id = sd.practitioner_id);
	GET DIAGNOSTICS v_deleted = ROW_COUNT;

	RETURN jsonb_build_object(
		'total', (SELECT count(*) FROM refresh_search),
		'written', v_written,
		'deleted', v_deleted
	);
END
$$;
--> statement-breakpoint

-- The Polish establishments with an operator, rebuilt now rather than at the next import.
SELECT directory.refresh_search_docs(ARRAY(
	SELECT DISTINCT q.practitioner_id
	FROM directory.practitioner_qualifications q
	JOIN directory.practitioners p ON p.id = q.practitioner_id
	WHERE p.country = 'PL' AND q.source = 'podmiot'
));

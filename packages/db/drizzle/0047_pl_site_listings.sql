-- Poland's places listed by their own kinds, and place counts that count a page once (#283).
--
-- A Polish page is an RPWDL establishment, and its places of care are many: a laboratory network
-- with one GP clinic has some 830 collection points, a hospital an ambulance base in another
-- town. Each place was listed under the establishment's one kind (every collection point among
-- the GP clinics, the ambulance base among the hospitals). The import now reads each place's
-- kind from its own cells and writes the listing it belongs to on its activity
-- (`activities.listing_slug`); a place nobody visits is a `non_clinical` activity, never listed
-- nor shown. Every other market leaves the column null: its activities are listed under their
-- practitioner's listing, as before.
--
-- refresh_landing_pages() therefore lists an activity under `coalesce(activities.listing_slug,
-- practitioners.listing_slug)`, and keeps how many distinct practitioners each place and each
-- market lists, all listings together (`directory.place_counts`): a page listed under two kinds
-- in a place, or with places in several places of a region, is counted once there. The hubs, the
-- homes' place tiles and the directory read these counts. For every market but Poland they equal
-- the sums of the listing counts they replace. Otherwise as in 0032.
--
-- Safe on a live database: a new table, a nullable column (no rewrite), a function replaced with
-- the same signature (it keeps its grants). The counts are filled once here.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint

CREATE TABLE "directory"."place_counts" (
	"key" text PRIMARY KEY NOT NULL,
	"country" text NOT NULL,
	"place_id" integer,
	"practitioner_count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "directory"."activities" ADD COLUMN "listing_slug" text;--> statement-breakpoint
ALTER TABLE "directory"."place_counts" ADD CONSTRAINT "place_counts_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "directory"."places"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

-- A read model the import rebuilds, as landing_pages (0004); the app reads it (and rebuilds it
-- with the listings after a removal) through its default privileges.
GRANT SELECT, INSERT, UPDATE, DELETE ON directory.place_counts TO apercura_etl;
--> statement-breakpoint
-- The import owns the column, as the activities' other source columns.
GRANT UPDATE (listing_slug) ON directory.activities TO apercura_etl;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION directory.refresh_landing_pages(p_run_id integer)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
	v_inserted integer;
	v_updated integer;
	v_deleted integer;
	v_tags integer;
BEGIN
	-- Who each listing lists in each place: a practitioner under the listing of each of its
	-- activities (a Polish establishment's place under its own kind, #283), else its own.
	DROP TABLE IF EXISTS pg_temp.refresh_members;
	CREATE TEMP TABLE refresh_members ON COMMIT DROP AS
	WITH base AS (
		SELECT DISTINCT p.id AS practitioner_id, p.country,
			coalesce(a.listing_slug, p.listing_slug) AS listing_slug, s.place_id,
			p.billing_sector, p.carte_vitale, (p.next_free_at IS NOT NULL) AS online
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id
			AND a.removed_at IS NULL AND NOT a.hidden
			AND a.practice_kind IN ('office', 'health_center', 'hospital')
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL AND s.place_id IS NOT NULL
		WHERE p.indexable AND p.listing_slug IS NOT NULL
	),
	expanded AS (
		SELECT b.practitioner_id, b.country, b.listing_slug, b.place_id, b.billing_sector,
			b.carte_vitale, b.online
		FROM base b
		UNION
		SELECT b.practitioner_id, b.country, b.listing_slug, pl.parent_id, b.billing_sector,
			b.carte_vitale, b.online
		FROM base b
		JOIN directory.places pl ON pl.id = b.place_id AND pl.kind = 'arrondissement'
		JOIN directory.places parent ON parent.id = pl.parent_id
			AND NOT (parent.country = 'FR' AND parent.code = '75056')
			AND NOT (parent.country = 'AT' AND parent.code = '90001')
			AND NOT (parent.country = 'CZ' AND parent.code = '554782')
		UNION
		SELECT b.practitioner_id, b.country, b.listing_slug, d.id, b.billing_sector,
			b.carte_vitale, b.online
		FROM base b
		JOIN directory.places pl ON pl.id = b.place_id
		JOIN directory.places d ON d.country = pl.country AND d.kind = 'department'
			AND d.code = pl.department_code
		UNION
		-- The UK lists by region too: England's regions and the other nations (#125); so does
		-- Italy, whose health service is run by its twenty regions (#150), Switzerland, by its
		-- 26 cantons (#154), Poland, by its sixteen voivodeships (#164), and Lithuania, by its ten
		-- counties (#170).
		SELECT b.practitioner_id, b.country, b.listing_slug, r.id, b.billing_sector,
			b.carte_vitale, b.online
		FROM base b
		JOIN directory.places pl ON pl.id = b.place_id AND pl.country IN ('GB', 'IT', 'CH', 'PL', 'LT')
		JOIN directory.places r ON r.country = pl.country AND r.kind = 'region'
			AND r.code = pl.region_code
		UNION
		SELECT b.practitioner_id, b.country, b.listing_slug, NULL::integer, b.billing_sector,
			b.carte_vitale, b.online
		FROM base b
	)
	SELECT DISTINCT practitioner_id, country, listing_slug, place_id, billing_sector,
		carte_vitale, online
	FROM expanded;

	DROP TABLE IF EXISTS pg_temp.refresh_landing;
	CREATE TEMP TABLE refresh_landing ON COMMIT DROP AS
	WITH members AS (
		SELECT * FROM refresh_members
	),
	per_sector AS (
		SELECT country, listing_slug, place_id, coalesce(billing_sector, 'unknown') AS sector,
			count(DISTINCT practitioner_id) AS n
		FROM members
		GROUP BY 1, 2, 3, 4
	),
	sectors AS (
		SELECT country, listing_slug, place_id,
			jsonb_object_agg(sector, n ORDER BY sector) AS billing_sectors
		FROM per_sector
		GROUP BY 1, 2, 3
	),
	totals AS (
		SELECT country, listing_slug, place_id, count(DISTINCT practitioner_id)::integer AS n,
			count(DISTINCT practitioner_id) FILTER (WHERE online)::integer AS online,
			count(DISTINCT practitioner_id) FILTER (WHERE carte_vitale)::integer AS carte_vitale_yes,
			count(DISTINCT practitioner_id) FILTER (WHERE carte_vitale = false)::integer AS carte_vitale_no,
			md5(string_agg(DISTINCT practitioner_id::text, ',' ORDER BY practitioner_id::text))
				AS members_hash
		FROM members
		GROUP BY 1, 2, 3
	),
	-- A Swiss canton's only district (the BFS's stand-in for a canton without districts), and a
	-- Lithuanian city that is a municipality of its own.
	lone AS (
		SELECT min(d.id) AS id
		FROM directory.places d
		WHERE d.country = 'CH' AND d.kind = 'department' AND d.removed_at IS NULL
		GROUP BY d.region_code
		HAVING count(*) = 1
		UNION ALL
		-- A Lithuanian city that is a municipality of its own: its page is its municipality's.
		SELECT c.id
		FROM directory.places c
		WHERE c.country = 'LT' AND c.kind = 'commune'
			AND c.code IN ('31003', '17507', '18067', '28338', '23485', '10278', '23195', '21988')
	)
	SELECT
		t.listing_slug || ':' || coalesce(t.place_id::text, lower(t.country)) AS key,
		t.country,
		t.listing_slug,
		t.place_id,
		t.n AS practitioner_count,
		jsonb_build_object(
			'listingSlug', t.listing_slug,
			'placeId', t.place_id,
			'practitionerCount', t.n,
			'onlineBookingCount', t.online,
			'billingSectors', s.billing_sectors,
			'carteVitale', jsonb_build_object(
				'yes', t.carte_vitale_yes,
				'no', t.carte_vitale_no,
				'unknown', t.n - t.carte_vitale_yes - t.carte_vitale_no
			),
			'membersHash', t.members_hash
		) AS payload,
		(t.n >= 3 OR (t.n >= 2 AND coalesce(old.indexable, false))) AND lone.id IS NULL AS indexable
	FROM totals t
	-- Country pages have no place: compared as 0 (place ids start at 1), so the join
	-- hashes on every column instead of filtering every pair of a slug (#90).
	JOIN sectors s ON s.country = t.country AND s.listing_slug = t.listing_slug
		AND coalesce(s.place_id, 0) = coalesce(t.place_id, 0)
	LEFT JOIN directory.landing_pages old
		ON old.key = t.listing_slug || ':' || coalesce(t.place_id::text, lower(t.country))
	LEFT JOIN lone ON lone.id = t.place_id;

	DROP TABLE IF EXISTS pg_temp.refresh_landing_changed;
	CREATE TEMP TABLE refresh_landing_changed (key text, inserted boolean) ON COMMIT DROP;

	WITH upserted AS (
		INSERT INTO directory.landing_pages AS lp (
			key, country, listing_slug, place_id, practitioner_count, payload, indexable,
			content_hash, content_updated_at
		)
		SELECT r.key, r.country, r.listing_slug, r.place_id, r.practitioner_count, r.payload,
			r.indexable, md5(r.payload::text || '|' || r.indexable::text), now()
		FROM refresh_landing r
		ON CONFLICT (key) DO UPDATE SET
			country = excluded.country,
			practitioner_count = excluded.practitioner_count,
			payload = excluded.payload,
			indexable = excluded.indexable,
			content_hash = excluded.content_hash,
			content_updated_at = excluded.content_updated_at
		WHERE lp.content_hash IS DISTINCT FROM excluded.content_hash
			OR lp.country IS DISTINCT FROM excluded.country
		RETURNING lp.key, (xmax = 0) AS inserted
	)
	INSERT INTO refresh_landing_changed SELECT * FROM upserted;

	SELECT count(*) FILTER (WHERE inserted), count(*) FILTER (WHERE NOT inserted)
	INTO v_inserted, v_updated
	FROM refresh_landing_changed;

	WITH deleted AS (
		DELETE FROM directory.landing_pages lp
		WHERE NOT EXISTS (SELECT 1 FROM refresh_landing r WHERE r.key = lp.key)
		RETURNING lp.key
	)
	INSERT INTO refresh_landing_changed SELECT key, false FROM deleted;
	GET DIAGNOSTICS v_deleted = ROW_COUNT;

	-- How many distinct practitioners each place and each market lists, all listings together.
	-- They change only with a listing's members, whose tags (and the hubs and homes derived from
	-- them) the listings already send.
	DROP TABLE IF EXISTS pg_temp.refresh_place_counts;
	CREATE TEMP TABLE refresh_place_counts ON COMMIT DROP AS
	SELECT coalesce(place_id::text, lower(country)) AS key, country, place_id,
		count(DISTINCT practitioner_id)::integer AS practitioner_count
	FROM refresh_members
	GROUP BY country, place_id;

	INSERT INTO directory.place_counts AS pc (key, country, place_id, practitioner_count)
	SELECT r.key, r.country, r.place_id, r.practitioner_count
	FROM refresh_place_counts r
	ON CONFLICT (key) DO UPDATE SET
		country = excluded.country,
		place_id = excluded.place_id,
		practitioner_count = excluded.practitioner_count
	WHERE (pc.country, pc.place_id, pc.practitioner_count)
		IS DISTINCT FROM (excluded.country, excluded.place_id, excluded.practitioner_count);

	DELETE FROM directory.place_counts pc
	WHERE NOT EXISTS (SELECT 1 FROM refresh_place_counts r WHERE r.key = pc.key);

	SELECT directory.enqueue_tags(p_run_id, array_agg('listing:' || key)) INTO v_tags
	FROM refresh_landing_changed;

	RETURN jsonb_build_object(
		'total', (SELECT count(*) FROM refresh_landing),
		'indexable', (SELECT count(*) FROM refresh_landing WHERE indexable),
		'inserted', v_inserted,
		'updated', v_updated,
		'deleted', v_deleted,
		'tags', coalesce(v_tags, 0)
	);
END
$$;
--> statement-breakpoint

-- The counts, once, from the activities as they are: every listing is unchanged (no activity has
-- a listing of its own before Poland's next import), so this adds the counts and nothing else.
INSERT INTO directory.place_counts (key, country, place_id, practitioner_count)
WITH base AS (
	SELECT DISTINCT p.id AS practitioner_id, p.country, s.place_id
	FROM directory.practitioners p
	JOIN directory.activities a ON a.practitioner_id = p.id
		AND a.removed_at IS NULL AND NOT a.hidden
		AND a.practice_kind IN ('office', 'health_center', 'hospital')
	JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL AND s.place_id IS NOT NULL
	WHERE p.indexable AND p.listing_slug IS NOT NULL
),
expanded AS (
	SELECT b.practitioner_id, b.country, b.place_id FROM base b
	UNION
	SELECT b.practitioner_id, b.country, pl.parent_id
	FROM base b
	JOIN directory.places pl ON pl.id = b.place_id AND pl.kind = 'arrondissement'
	JOIN directory.places parent ON parent.id = pl.parent_id
		AND NOT (parent.country = 'FR' AND parent.code = '75056')
		AND NOT (parent.country = 'AT' AND parent.code = '90001')
		AND NOT (parent.country = 'CZ' AND parent.code = '554782')
	UNION
	SELECT b.practitioner_id, b.country, d.id
	FROM base b
	JOIN directory.places pl ON pl.id = b.place_id
	JOIN directory.places d ON d.country = pl.country AND d.kind = 'department'
		AND d.code = pl.department_code
	UNION
	SELECT b.practitioner_id, b.country, r.id
	FROM base b
	JOIN directory.places pl ON pl.id = b.place_id AND pl.country IN ('GB', 'IT', 'CH', 'PL', 'LT')
	JOIN directory.places r ON r.country = pl.country AND r.kind = 'region'
		AND r.code = pl.region_code
	UNION
	SELECT b.practitioner_id, b.country, NULL::integer FROM base b
)
SELECT coalesce(place_id::text, lower(country)), country, place_id,
	count(DISTINCT practitioner_id)::integer
FROM expanded
GROUP BY country, place_id;
--> statement-breakpoint

RESET lock_timeout;

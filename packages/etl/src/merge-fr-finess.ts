/**
 * France's establishments (#323): the FINESS+ establishments a patient can visit or contact
 * (`FR_ESTABLISHMENT_KINDS`: pharmacies, EHPAD, laboratories, health centres, hospitals…), each
 * a page of its own whether or not a practitioner of the registry works there. Runs in the French
 * import's one transaction, after the FINESS+ enrichment of the registry's sites
 * (`enrichFromFiness`, which builds `run_finess`).
 *
 * An establishment is a row of `directory.practitioners` under the scheme `FR-FINESS` (the page's
 * subject, keyed by its FINESS ET number, its name in `last_name`, its kind as its profession),
 * with its own place: a site of source `finess` keyed by the same number, at FINESS+'s WGS84
 * point (else its commune's centroid), linked by one activity. The read models then list it under
 * its kind's listing, count it in its places and find it by name, as any facility of the other
 * markets.
 *
 * Its page is `/etablissement/{slug}`, and a page that exists keeps its URL: the slug is the one
 * the registry's site of the same number already has (`enrichFromFiness`), else its FINESS name's
 * (`establishmentSlug`). The establishment's own place holds that slug only when no live site of
 * the registry does; the page reads both (`apps/web/src/server/queries/establishment.ts`).
 *
 * An establishment missing from two runs' files (closed, or moved out of the kinds kept) is
 * removed, as a practitioner absent from two files. A run without the FINESS+ file changes none.
 */
import {
	FR_AMELI_SPECIALTY_SLUGS,
	FR_ESTABLISHMENT_KINDS,
	FR_FINESS_SCHEME,
	FR_FINESS_SITE_SOURCE,
} from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import type { MergeContext } from "./merge";

type Returned = { id: number; inserted: boolean }[];

const split = (rows: Returned) => ({
	inserted: rows.filter((row) => row.inserted).length,
	updated: rows.filter((row) => !row.inserted).length,
});

/** Every FINESS category kept, with its kind's profession, listing and practice kind. */
export function establishmentCategories() {
	return Object.entries(FR_ESTABLISHMENT_KINDS).flatMap(([profession, kind]) =>
		kind.categories.map((category) => ({
			category,
			profession_code: profession,
			listing_slug: kind.slug,
			practice_kind: kind.practiceKind,
		})),
	);
}

export type EstablishmentMerge = {
	skipped: boolean;
	/** Open establishments of the kinds kept, in the file. */
	kept: number;
	/** Per profession (`FR_PHARMACY`…): open establishments of the kind in the file. */
	byKind: Record<string, number>;
	/** Placed in no commune (their code and postcode match none): left out. */
	unplaced: number;
	/** Sites placed using INSEE historical commune codes. */
	historicalCommunes: number;
	/** Out of `--department`. */
	outOfScope: number;
	/** Objected to (`directory.suppressions`, scheme `FR-FINESS`): left out. */
	suppressed: number;
	pages: { inserted: number; updated: number };
	sites: { inserted: number; updated: number };
	activities: { inserted: number; updated: number };
	/** Pages whose place reuses the slug of a registry site (an existing page keeps its URL). */
	slugsFromSites: number;
	/** Slugs taken back from removed sites, which serve no page. */
	slugsReleased: number;
	missing: number;
	removed: number;
	/** Sites written (cache tags). */
	ids: number[];
};

const EMPTY: EstablishmentMerge = {
	skipped: true,
	kept: 0,
	byKind: {},
	unplaced: 0,
	historicalCommunes: 0,
	outOfScope: 0,
	suppressed: 0,
	pages: { inserted: 0, updated: 0 },
	sites: { inserted: 0, updated: 0 },
	activities: { inserted: 0, updated: 0 },
	slugsFromSites: 0,
	slugsReleased: 0,
	missing: 0,
	removed: 0,
	ids: [],
};

/**
 * Merges the establishments of the kinds kept from `run_finess` (see the module comment).
 * `formerCommunes` places an establishment still filed under a former commune's code, as the
 * registry's structures (`stageSites`).
 */
export async function mergeFinessEstablishments(
	tx: TransactionSql,
	ctx: MergeContext,
	formerCommunes: ReadonlyMap<string, string> = new Map(),
	historicalCommunes: ReadonlyMap<string, string> = new Map(),
): Promise<EstablishmentMerge> {
	const [{ staged } = { staged: 0 }] = await tx<{ staged: number }[]>`
		SELECT count(*)::integer AS staged FROM directory.stg_finess
	`;
	// Without the file (unavailable this run), every establishment stays as it is.
	if (staged === 0) return EMPTY;

	await tx`
		CREATE TEMP TABLE run_establishments ON COMMIT DROP AS
		SELECT f.finess_et, f.name, f.slug AS finess_slug, f.category_code, k.profession_code,
			k.listing_slug, k.practice_kind, f.commune_code, f.postcode, f.city, f.address_line,
			f.address_complement, f.latitude::float8 AS latitude, f.longitude::float8 AS longitude,
			f.phone, NULL::integer AS place_id, NULL::text AS slug, true AS in_scope,
			false AS suppressed
		FROM directory.stg_finess f
		JOIN jsonb_to_recordset(${JSON.stringify(establishmentCategories())}::text::jsonb)
			AS k (category text, profession_code text, listing_slug text, practice_kind text)
			ON k.category = f.category_code
		WHERE f.name IS NOT NULL
	`;
	// One row per number (the file lists an establishment once; a repeat would be the same one).
	await tx`
		DELETE FROM run_establishments e
		USING run_establishments other
		WHERE other.finess_et = e.finess_et AND other.ctid < e.ctid
	`;
	await tx`ALTER TABLE run_establishments ADD PRIMARY KEY (finess_et)`;
	await tx`ANALYZE run_establishments`;

	const historicalResolved = await placeEstablishments(tx, formerCommunes, historicalCommunes);
	const suppressed = await tx`
		UPDATE run_establishments e SET suppressed = true
		FROM directory.suppressions s
		WHERE s.country = 'FR' AND s.id_scheme = ${FR_FINESS_SCHEME} AND s.national_id = e.finess_et
	`;
	if (ctx.department) {
		await tx`
			UPDATE run_establishments e SET in_scope = false
			FROM directory.places p
			WHERE p.id = e.place_id AND p.department_code IS DISTINCT FROM ${ctx.department}::text
		`;
		await tx`UPDATE run_establishments SET in_scope = false WHERE place_id IS NULL`;
	}

	// The page's slug never changes: an establishment's own, else the live registry site's of the
	// same number (its page is already published under it), else its FINESS name's.
	await tx`
		WITH own AS (
			SELECT p.national_id, p.slug FROM directory.practitioners p
			WHERE p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME}
		),
		published AS (
			SELECT DISTINCT ON (s.finess_et) s.finess_et, s.slug
			FROM directory.sites s
			JOIN run_establishments e ON e.finess_et = s.finess_et
			WHERE s.slug IS NOT NULL AND s.removed_at IS NULL AND s.source <> ${FR_FINESS_SITE_SOURCE}
			ORDER BY s.finess_et, s.id
		)
		UPDATE run_establishments e SET slug = coalesce(o.slug, pb.slug, e.finess_slug)
		FROM run_establishments x
		LEFT JOIN own o ON o.national_id = x.finess_et
		LEFT JOIN published pb ON pb.finess_et = x.finess_et
		WHERE x.finess_et = e.finess_et
	`;
	const [counts] = await tx<
		{
			kept: number;
			unplaced: number;
			out_of_scope: number;
			from_sites: number;
		}[]
	>`
		SELECT count(*)::integer AS kept,
			count(*) FILTER (WHERE place_id IS NULL)::integer AS unplaced,
			count(*) FILTER (WHERE NOT in_scope AND place_id IS NOT NULL)::integer AS out_of_scope,
			count(*) FILTER (WHERE slug IS DISTINCT FROM finess_slug)::integer AS from_sites
		FROM run_establishments
	`;
	const byKind = await tx<{ profession_code: string; count: number }[]>`
		SELECT profession_code, count(*)::integer AS count FROM run_establishments
		GROUP BY profession_code ORDER BY profession_code
	`;

	// A removed site serves no page: its slug goes to the establishment that now needs it.
	const released = await tx`
		UPDATE directory.sites s SET slug = NULL, updated_at = now()
		FROM run_establishments e
		WHERE s.slug = e.slug AND s.removed_at IS NOT NULL
			AND NOT (s.source = ${FR_FINESS_SITE_SOURCE} AND s.source_key = e.finess_et)
			AND e.in_scope AND NOT e.suppressed AND e.place_id IS NOT NULL
	`;

	const sites = await tx<Returned>`
		WITH src AS (
			SELECT e.*, pl.centroid,
				CASE WHEN EXISTS (
					SELECT 1 FROM directory.sites o
					WHERE o.slug = e.slug
						AND NOT (o.source = ${FR_FINESS_SITE_SOURCE} AND o.source_key = e.finess_et)
				) THEN NULL ELSE e.slug END AS own_slug
			FROM run_establishments e
			JOIN directory.places pl ON pl.id = e.place_id
			WHERE e.in_scope AND NOT e.suppressed
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, name, address_line, address_complement, postcode, commune_code,
			commune_label, country_code, place_id, location, geo_precision, geo_source, address_hash,
			phone, finess_et, finess_name, finess_category_code, slug, source_hash, source_seen_at
		)
		SELECT ${FR_FINESS_SITE_SOURCE}, src.finess_et, src.practice_kind, src.name, src.address_line,
			src.address_complement, src.postcode, src.commune_code, src.city, 'FR', src.place_id,
			CASE WHEN src.latitude IS NOT NULL AND src.longitude IS NOT NULL
				THEN ST_SetSRID(ST_MakePoint(src.longitude, src.latitude), 4326)::geography
				ELSE src.centroid END,
			CASE WHEN src.latitude IS NOT NULL AND src.longitude IS NOT NULL THEN 'address'
				WHEN src.centroid IS NOT NULL THEN 'city' END,
			CASE WHEN src.latitude IS NOT NULL AND src.longitude IS NOT NULL THEN 'finess'
				WHEN src.centroid IS NOT NULL THEN 'centroid' END,
			md5(concat_ws('|', src.address_line, src.postcode, src.commune_code, src.place_id)),
			src.phone, src.finess_et, src.name, src.category_code, src.own_slug,
			md5(concat_ws('|', src.practice_kind, src.name, src.address_line, src.address_complement,
				src.postcode, src.commune_code, src.city, src.place_id, src.latitude, src.longitude,
				src.phone, src.category_code, src.own_slug)),
			now()
		FROM src
		ON CONFLICT (source, source_key) DO UPDATE SET
			kind = excluded.kind,
			name = excluded.name,
			address_line = excluded.address_line,
			address_complement = excluded.address_complement,
			postcode = excluded.postcode,
			commune_code = excluded.commune_code,
			commune_label = excluded.commune_label,
			country_code = excluded.country_code,
			place_id = excluded.place_id,
			location = excluded.location,
			geo_precision = excluded.geo_precision,
			geo_source = excluded.geo_source,
			address_hash = excluded.address_hash,
			phone = excluded.phone,
			finess_et = excluded.finess_et,
			finess_name = excluded.finess_name,
			finess_category_code = excluded.finess_category_code,
			slug = excluded.slug,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE s.source_hash IS DISTINCT FROM excluded.source_hash OR s.removed_at IS NOT NULL
		RETURNING s.id, (xmax = 0) AS inserted
	`;

	const pages = await tx<Returned>`
		INSERT INTO directory.practitioners AS p (
			country, id_scheme, national_id, first_name, last_name, first_name_source,
			last_name_source, profession_code, primary_specialty_code, listing_slug, slug,
			source_hash, source_seen_at, missing_runs, status
		)
		SELECT 'FR', ${FR_FINESS_SCHEME}, e.finess_et, '', e.name, '', e.name, e.profession_code,
			NULL, e.listing_slug, e.slug,
			md5(concat_ws('|', e.name, e.profession_code, e.listing_slug)),
			now(), 0, 'active'
		FROM run_establishments e
		WHERE e.in_scope AND NOT e.suppressed AND e.place_id IS NOT NULL
		ON CONFLICT (country, id_scheme, national_id) DO UPDATE SET
			first_name = excluded.first_name,
			last_name = excluded.last_name,
			first_name_source = excluded.first_name_source,
			last_name_source = excluded.last_name_source,
			profession_code = excluded.profession_code,
			primary_specialty_code = excluded.primary_specialty_code,
			listing_slug = excluded.listing_slug,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			missing_runs = 0,
			removed_at = NULL,
			status = CASE WHEN p.status = 'removed' THEN 'active' ELSE p.status END,
			updated_at = now()
		WHERE p.source_hash IS DISTINCT FROM excluded.source_hash
			OR p.missing_runs > 0
			OR p.status = 'removed'
		RETURNING p.id, (xmax = 0) AS inserted
	`;

	const activities = await tx<Returned>`
		INSERT INTO directory.activities AS a (
			practitioner_id, site_id, source, source_key, practice_kind, is_primary, source_hash,
			source_seen_at
		)
		SELECT p.id, s.id, ${FR_FINESS_SITE_SOURCE}, e.finess_et, e.practice_kind, true,
			md5(concat_ws('|', s.id, e.practice_kind)), now()
		FROM run_establishments e
		JOIN directory.practitioners p ON p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME}
			AND p.national_id = e.finess_et AND p.status = 'active'
		JOIN directory.sites s ON s.source = ${FR_FINESS_SITE_SOURCE} AND s.source_key = e.finess_et
		WHERE e.in_scope AND NOT e.suppressed AND e.place_id IS NOT NULL
		ON CONFLICT (source, source_key) DO UPDATE SET
			site_id = excluded.site_id,
			practice_kind = excluded.practice_kind,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE a.source_hash IS DISTINCT FROM excluded.source_hash OR a.removed_at IS NOT NULL
		RETURNING a.id, (xmax = 0) AS inserted
	`;

	// Missing from the file (closed, or out of the kinds kept): removed on the second run, as a
	// practitioner. An establishment still in the file but placed nowhere, or out of the
	// department imported, is not missing.
	const missing = await tx`
		UPDATE directory.practitioners p SET missing_runs = p.missing_runs + 1, updated_at = now()
		WHERE p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME} AND p.status = 'active'
			AND NOT EXISTS (SELECT 1 FROM run_establishments e WHERE e.finess_et = p.national_id)
	`;
	const removed = await tx<{ id: number }[]>`
		UPDATE directory.practitioners SET status = 'removed', removed_at = now(), indexable = false,
			updated_at = now()
		WHERE country = 'FR' AND id_scheme = ${FR_FINESS_SCHEME} AND status = 'active'
			AND missing_runs >= 2
		RETURNING id
	`;
	const closedSites = await tx<{ site_id: number }[]>`
		UPDATE directory.activities a SET removed_at = now(), updated_at = now()
		FROM directory.practitioners p
		WHERE p.id = a.practitioner_id AND a.source = ${FR_FINESS_SITE_SOURCE}
			AND a.removed_at IS NULL AND p.status <> 'active'
		RETURNING a.site_id
	`;

	return {
		skipped: false,
		kept: counts?.kept ?? 0,
		byKind: Object.fromEntries(byKind.map((row) => [row.profession_code, row.count])),
		unplaced: counts?.unplaced ?? 0,
		historicalCommunes: historicalResolved,
		outOfScope: counts?.out_of_scope ?? 0,
		suppressed: suppressed.count,
		pages: split(pages),
		sites: split(sites),
		activities: split(activities),
		slugsFromSites: counts?.from_sites ?? 0,
		slugsReleased: released.count,
		missing: missing.count,
		removed: removed.length,
		ids: [...sites.map((row) => row.id), ...closedSites.map((row) => row.site_id)],
	};
}

/**
 * Resolves the commune or arrondissement of every establishment, as `stageSites` does for the
 * registry's structures: its commune code (an arrondissement's in Paris, Lyon and Marseille), a
 * former commune's (the commune that absorbed it), a whole PLM city's (its arrondissement by
 * postcode), else the postcode's only arrondissement or commune, or the commune of the postcode
 * named as the address's town.
 */
async function placeEstablishments(
	tx: TransactionSql,
	formerCommunes: ReadonlyMap<string, string>,
	historicalCommunes: ReadonlyMap<string, string>,
): Promise<number> {
	await tx`
		UPDATE run_establishments e SET place_id = p.id
		FROM directory.places p
		WHERE p.country = 'FR' AND p.kind IN ('commune', 'arrondissement') AND p.code = e.commune_code
			AND p.removed_at IS NULL
	`;
	if (formerCommunes.size > 0) {
		const pairs = [...formerCommunes].map(([code, target]) => ({ code, target }));
		await tx`
			UPDATE run_establishments e SET place_id = p.id
			FROM jsonb_to_recordset(${JSON.stringify(pairs)}::text::jsonb) AS f (code text, target text)
			JOIN directory.places p ON p.country = 'FR' AND p.kind = 'commune' AND p.code = f.target
				AND p.removed_at IS NULL
			WHERE e.place_id IS NULL AND e.commune_code = f.code
		`;
	}
	let historicalResolved = 0;
	if (historicalCommunes.size > 0) {
		const pairs = [...historicalCommunes].map(([code, target]) => ({ code, target }));
		const updated = await tx`
			UPDATE run_establishments e SET place_id = p.id
			FROM jsonb_to_recordset(${JSON.stringify(pairs)}::text::jsonb) AS f (code text, target text)
			JOIN directory.places p ON p.country = 'FR' AND p.kind = 'commune' AND p.code = f.target
				AND p.removed_at IS NULL
			WHERE e.place_id IS NULL AND e.commune_code = f.code
				AND (e.postcode IS NULL OR p.postcodes @> ARRAY[e.postcode])
		`;
		historicalResolved = updated.count;
	}

	await tx`
		UPDATE run_establishments e SET place_id = x.child_id
		FROM (
			SELECT e.finess_et, min(c.id) AS child_id
			FROM run_establishments e
			JOIN directory.places c ON c.parent_id = e.place_id AND c.kind = 'arrondissement'
				AND c.postcodes @> ARRAY[e.postcode]
			WHERE e.postcode IS NOT NULL
			GROUP BY e.finess_et
			HAVING count(*) = 1
		) x
		WHERE x.finess_et = e.finess_et
	`;
	await tx`
		UPDATE run_establishments e SET place_id = x.place_id
		FROM (
			SELECT e.finess_et,
				CASE
					WHEN count(*) FILTER (WHERE p.kind = 'arrondissement') = 1
						THEN min(p.id) FILTER (WHERE p.kind = 'arrondissement')
					WHEN count(*) FILTER (WHERE p.kind = 'arrondissement') = 0 AND count(*) = 1
						THEN min(p.id)
					WHEN count(*) FILTER (WHERE p.kind = 'arrondissement') = 0
						AND count(*) FILTER (WHERE directory.match_key(p.name) = directory.match_key(e.city)) = 1
						THEN min(p.id) FILTER (WHERE directory.match_key(p.name) = directory.match_key(e.city))
				END AS place_id
			FROM run_establishments e
			JOIN directory.places p ON p.country = 'FR' AND p.kind IN ('commune', 'arrondissement')
				AND p.removed_at IS NULL AND p.postcodes @> ARRAY[e.postcode]
			WHERE e.place_id IS NULL AND e.postcode IS NOT NULL
			GROUP BY e.finess_et
		) x
		WHERE x.finess_et = e.finess_et AND x.place_id IS NOT NULL
	`;
	return historicalResolved;
}

export type AmeliCdsMatch = {
	skipped: boolean;
	/** Centres of the list. */
	centres: number;
	/** Centres matched to a health centre's page: same FINESS ET number and postcode. */
	matched: number;
	/** In the list, but no health centre's page has its number. */
	noEstablishment: number;
	/** Its number is a health centre's page, at another postcode: not used. */
	otherPostcode: number;
	/** Matched centres whose page shows the list's phone (FINESS+ gives none). */
	phones: number;
	/** Matched centres with at least one specialty listed. */
	withSpecialties: number;
	updated: number;
	cleared: number;
	/** Sites written (cache tags). */
	ids: number[];
};

/**
 * Ameli's list of health centres (#323), matched cautiously: a centre's rows are used only for
 * the page of a health centre (`FR_HEALTH_CENTRE`) with the same FINESS ET number and the same
 * postcode, and only when its rows agree (one postcode, at most one phone). The list's phone goes
 * on the centre's activity (`ameli_phone`), shown with Ameli as its source where FINESS+ gives
 * none, as a practitioner's (#290); the specialties it offers on its place
 * (`sites.ameli_specialties`), as the listings they belong to. Every value no longer matched is
 * cleared. A run without the list changes nothing.
 */
export async function matchAmeliCds(tx: TransactionSql): Promise<AmeliCdsMatch> {
	const [{ staged } = { staged: 0 }] = await tx<{ staged: number }[]>`
		SELECT count(*)::integer AS staged FROM directory.stg_ameli_cds
	`;
	if (staged === 0) {
		return {
			skipped: true,
			centres: 0,
			matched: 0,
			noEstablishment: 0,
			otherPostcode: 0,
			phones: 0,
			withSpecialties: 0,
			updated: 0,
			cleared: 0,
			ids: [],
		};
	}
	const slugs = Object.entries(FR_AMELI_SPECIALTY_SLUGS).map(([code, listings]) => ({
		code,
		slug: listings[0],
	}));
	await tx`
		CREATE TEMP TABLE run_cds ON COMMIT DROP AS
		SELECT c.finess_et,
			min(c.postcode) AS postcode,
			count(DISTINCT c.postcode) AS postcodes,
			min(c.phone) AS phone,
			count(DISTINCT c.phone) AS phones,
			coalesce(
				array_agg(DISTINCT m.slug ORDER BY m.slug) FILTER (WHERE m.slug IS NOT NULL),
				'{}'
			) AS specialties
		FROM directory.stg_ameli_cds c
		LEFT JOIN jsonb_to_recordset(${JSON.stringify(slugs)}::text::jsonb) AS m (code text, slug text)
			ON m.code = c.specialty_code
		GROUP BY c.finess_et
	`;
	await tx`ALTER TABLE run_cds ADD PRIMARY KEY (finess_et)`;
	await tx`
		CREATE TEMP TABLE cds_matches ON COMMIT DROP AS
		SELECT a.id AS activity_id, s.id AS site_id,
			CASE WHEN c.phones = 1 THEN c.phone END AS phone,
			CASE WHEN cardinality(c.specialties) > 0 THEN c.specialties END AS specialties
		FROM run_cds c
		JOIN directory.practitioners p ON p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME}
			AND p.national_id = c.finess_et AND p.status = 'active' AND p.profession_code = 'FR_HEALTH_CENTRE'
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.source = ${FR_FINESS_SITE_SOURCE}
			AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
		WHERE c.postcodes = 1 AND c.postcode = s.postcode
	`;
	const [counts] = await tx<
		{
			centres: number;
			matched: number;
			no_establishment: number;
			other_postcode: number;
			phones: number;
			with_specialties: number;
		}[]
	>`
		SELECT (SELECT count(*) FROM run_cds)::integer AS centres,
			(SELECT count(*) FROM cds_matches)::integer AS matched,
			(SELECT count(*) FROM run_cds c WHERE NOT EXISTS (
				SELECT 1 FROM directory.practitioners p
				WHERE p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME}
					AND p.national_id = c.finess_et AND p.status = 'active'
					AND p.profession_code = 'FR_HEALTH_CENTRE'))::integer AS no_establishment,
			(SELECT count(*) FROM run_cds c
				JOIN directory.practitioners p ON p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME}
					AND p.national_id = c.finess_et AND p.status = 'active'
					AND p.profession_code = 'FR_HEALTH_CENTRE'
				WHERE NOT EXISTS (SELECT 1 FROM cds_matches m
					JOIN directory.activities a ON a.id = m.activity_id
					WHERE a.practitioner_id = p.id))::integer AS other_postcode,
			(SELECT count(*) FROM cds_matches m JOIN directory.sites s ON s.id = m.site_id
				WHERE m.phone IS NOT NULL AND s.phone IS NULL)::integer AS phones,
			(SELECT count(*) FROM cds_matches WHERE specialties IS NOT NULL)::integer AS with_specialties
	`;
	const phones = await tx<{ site_id: number }[]>`
		UPDATE directory.activities a SET ameli_phone = m.phone, updated_at = now()
		FROM cds_matches m
		WHERE a.id = m.activity_id AND a.ameli_phone IS DISTINCT FROM m.phone
		RETURNING m.site_id
	`;
	const specialties = await tx<{ id: number }[]>`
		UPDATE directory.sites s SET ameli_specialties = m.specialties, updated_at = now()
		FROM cds_matches m
		WHERE s.id = m.site_id AND s.ameli_specialties IS DISTINCT FROM m.specialties
		RETURNING s.id
	`;
	const clearedPhones = await tx<{ site_id: number }[]>`
		UPDATE directory.activities a SET ameli_phone = NULL, updated_at = now()
		WHERE a.source = ${FR_FINESS_SITE_SOURCE} AND a.ameli_phone IS NOT NULL
			AND NOT EXISTS (SELECT 1 FROM cds_matches m WHERE m.activity_id = a.id)
		RETURNING a.site_id
	`;
	const clearedSpecialties = await tx<{ id: number }[]>`
		UPDATE directory.sites s SET ameli_specialties = NULL, updated_at = now()
		WHERE s.source = ${FR_FINESS_SITE_SOURCE} AND s.ameli_specialties IS NOT NULL
			AND NOT EXISTS (SELECT 1 FROM cds_matches m WHERE m.site_id = s.id)
		RETURNING s.id
	`;
	return {
		skipped: false,
		centres: counts?.centres ?? 0,
		matched: counts?.matched ?? 0,
		noEstablishment: counts?.no_establishment ?? 0,
		otherPostcode: counts?.other_postcode ?? 0,
		phones: counts?.phones ?? 0,
		withSpecialties: counts?.with_specialties ?? 0,
		updated: phones.length + specialties.length,
		cleared: clearedPhones.length + clearedSpecialties.length,
		ids: [
			...phones.map((row) => row.site_id),
			...specialties.map((row) => row.id),
			...clearedPhones.map((row) => row.site_id),
			...clearedSpecialties.map((row) => row.id),
		],
	};
}

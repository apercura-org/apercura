/**
 * France's practitioners the registry places nowhere (#370): an RPPS record without any
 * "structure d'exercice" has no public address, so no page, while the Assurance Maladie's
 * directory (Ameli) may list the same person at a practice. When the match leaves no doubt, the
 * practitioner gets a page at Ameli's address, which the page says comes from Ameli.
 *
 * Ameli publishes no RPPS number, so the match rests on names and specialties, and is kept only
 * when nothing else could be meant (`AMELI_PRACTICE_VERDICTS_QUERY`). The practitioner's rows are
 * Ameli's rows with their normalized last and first names and a specialty compatible with their
 * listing (`FR_AMELI_SPECIALTY_SLUGS`):
 *
 * - the practitioner is active, of a profession imported, not suppressed, with no live registry
 *   activity at a place (an owner's own places do not count: the registry's gap is what is
 *   filled);
 * - no other practitioner of the registry, placed or not, of the same names and profession could
 *   be one of those rows: none whose listing is compatible with the row's specialty, nor any
 *   without a listing. Dr Yann Prigent, a GP the registry places nowhere, gets Ameli's GP row in
 *   Le Faouët although a biologist of the same names works in Brest: Ameli lists the biologist
 *   under his own specialty there;
 * - every Ameli row of those names in the profession is either one of the practitioner's or
 *   could be a namesake's: a row nobody else explains (a GP Ameli lists as a cardiologist too)
 *   leaves the person in doubt;
 * - the practitioner's rows are all placed in a commune, the same one: one Ameli practitioner, at
 *   one place;
 * - a row gives a street line (or a lieu-dit), not a postal box.
 *
 * Each distinct street address of those rows is a site of source `ameli` (keyed by its commune
 * and street key, shared by everyone Ameli lists there), and the practitioner's activity there an
 * activity of source `ameli`, an office, holding Ameli's phone for it (`ameli_phone`, shown as
 * Ameli's, never a claim's callback number). The geocoding locates and labels these sites as the
 * registry's. A practitioner who no longer matches (a registry address, a namesake, another
 * commune) loses the activity on the next run, and the site goes with its last activity.
 *
 * Runs in the French import's transaction, after the registry's merge and before geocoding. A run
 * without the Ameli file, or of one department (whose scope only holds practitioners with a
 * registry place there), changes none.
 */
import { FR_AMELI_SOURCE, FR_PROFESSIONS } from "@apercura/core/taxonomy";
import type { TransactionSql } from "./lib/db";
import { type MergeContext, stageAmeliRows } from "./merge";

type Returned = { id: number; inserted: boolean }[];

const split = (rows: Returned) => ({
	inserted: rows.filter((row) => row.inserted).length,
	updated: rows.filter((row) => !row.inserted).length,
});

/** Why a practitioner Ameli lists by name gets no address from it. */
export type AmeliPracticeVerdict =
	| "published"
	/** Another practitioner of the registry, of the same names and profession, could be Ameli's. */
	| "namesakes"
	/** A row of theirs is in no commune the import knows (a CEDEX postcode…): it could be elsewhere. */
	| "unplaced"
	/** Their rows are in several communes: two people, or two practices nothing tells apart. */
	| "several_communes"
	/**
	 * Ameli lists the names in the profession under a specialty neither the practitioner's listing
	 * nor a namesake's explains (a cardiologist Ameli lists as a GP).
	 */
	| "specialty"
	/** No street line, only a postal box or nothing. */
	| "no_address";

export type AmeliPracticeMerge = {
	skipped: boolean;
	/**
	 * Active practitioners of the professions imported, without any registry place, whose names an
	 * Ameli row of their profession carries, which no namesake of another specialty explains.
	 */
	candidates: number;
	/** Those published at Ameli's address. */
	published: number;
	/** Published, per profession code. */
	byProfession: Record<string, number>;
	/** Left out, per reason (see `AmeliPracticeVerdict`). */
	leftOut: Record<Exclude<AmeliPracticeVerdict, "published">, number>;
	sites: { inserted: number; updated: number };
	activities: { inserted: number; updated: number };
	/** Activities whose practitioner no longer matches. */
	removed: number;
	/** Sites written or left (cache tags). */
	ids: number[];
};

const EMPTY: AmeliPracticeMerge = {
	skipped: true,
	candidates: 0,
	published: 0,
	byProfession: {},
	leftOut: { namesakes: 0, unplaced: 0, several_communes: 0, specialty: 0, no_address: 0 },
	sites: { inserted: 0, updated: 0 },
	activities: { inserted: 0, updated: 0 },
	removed: 0,
	ids: [],
};

/**
 * One verdict per candidate (see the module comment), from these tables:
 *
 * - `ameli_address_people` (id, profession_code, listing_slug, status, last_key, first_key,
 *   placed, suppressed): every practitioner of the registry not removed, with whether they have a
 *   live registry place;
 * - `run_ameli` (line_no, last_key, first_key, specialty_code, place_id, address_line): Ameli's
 *   rows;
 * - `ameli_professions` (ameli_code, profession_code): the professions an Ameli specialty is of;
 * - `ameli_compatible` (ameli_code, listing_slug): the listings an Ameli specialty may describe.
 *
 * `$1` is the list of professions imported. Joins and aggregates only, linear at national scale.
 */
export const AMELI_PRACTICE_VERDICTS_QUERY = `
	WITH candidates AS (
		SELECT * FROM ameli_address_people
		WHERE status = 'active' AND NOT placed AND NOT suppressed AND listing_slug IS NOT NULL
			AND profession_code = ANY ($1::text[])
	),
	-- Each Ameli row of a candidate's names in their profession: whether it may be theirs, and how
	-- many namesakes of the profession it may be (one without a listing may be anyone).
	profession_rows AS (
		SELECT c.id AS practitioner_id, ra.line_no, ra.place_id, ra.address_line,
			bool_or(t.ameli_code IS NOT NULL) AS own,
			count(DISTINCT o.id) FILTER (
				WHERE o.id IS NOT NULL AND (o.listing_slug IS NULL OR ot.ameli_code IS NOT NULL)
			) AS others
		FROM candidates c
		JOIN run_ameli ra ON ra.last_key = c.last_key AND ra.first_key = c.first_key
		JOIN ameli_professions ap ON ap.ameli_code = ra.specialty_code
			AND ap.profession_code = c.profession_code
		LEFT JOIN ameli_compatible t ON t.ameli_code = ra.specialty_code
			AND t.listing_slug = c.listing_slug
		LEFT JOIN ameli_address_people o ON o.last_key = c.last_key AND o.first_key = c.first_key
			AND o.profession_code = c.profession_code AND o.id <> c.id
		LEFT JOIN ameli_compatible ot ON ot.ameli_code = ra.specialty_code
			AND ot.listing_slug = o.listing_slug
		GROUP BY c.id, ra.line_no, ra.place_id, ra.address_line
	),
	per_candidate AS (
		SELECT practitioner_id,
			count(*) FILTER (WHERE own) AS own_rows,
			count(*) FILTER (WHERE own AND others > 0) AS shared,
			count(*) FILTER (WHERE NOT own AND others = 0) AS unexplained,
			count(*) FILTER (WHERE own AND place_id IS NULL) AS unplaced,
			count(DISTINCT place_id) FILTER (WHERE own) AS communes,
			count(*) FILTER (WHERE own AND address_line IS NOT NULL) AS addressed
		FROM profession_rows
		GROUP BY practitioner_id
	)
	SELECT c.id AS practitioner_id, c.profession_code,
		CASE
			WHEN m.shared > 0 THEN 'namesakes'
			WHEN m.unexplained > 0 THEN 'specialty'
			WHEN m.unplaced > 0 THEN 'unplaced'
			WHEN m.communes > 1 THEN 'several_communes'
			WHEN m.addressed = 0 THEN 'no_address'
			ELSE 'published'
		END AS verdict
	FROM candidates c
	JOIN per_candidate m ON m.practitioner_id = c.id
	-- Rows a namesake of another specialty explains, and none of the candidate's: not them.
	WHERE m.own_rows > 0 OR m.unexplained > 0
`;

/** Builds `ameli_practice_verdicts` (see `AMELI_PRACTICE_VERDICTS_QUERY`). */
export async function buildAmeliPracticeVerdicts(
	tx: TransactionSql,
	professions: readonly string[],
) {
	await tx.unsafe(
		`CREATE TEMP TABLE ameli_practice_verdicts ON COMMIT DROP AS ${AMELI_PRACTICE_VERDICTS_QUERY}`,
		[professions as string[]],
	);
	await tx`ALTER TABLE ameli_practice_verdicts ADD PRIMARY KEY (practitioner_id)`;
	await tx`ANALYZE ameli_practice_verdicts`;
}

/** Publishes the practitioners the registry places nowhere at Ameli's address (module comment). */
export async function mergeAmeliPractices(
	tx: TransactionSql,
	ctx: MergeContext,
): Promise<AmeliPracticeMerge> {
	const [{ staged } = { staged: 0 }] = await tx<{ staged: number }[]>`
		SELECT count(*)::integer AS staged FROM directory.stg_ameli
	`;
	// Without the file (unavailable this run), or for one department, every address stays.
	if (staged === 0 || ctx.department) return EMPTY;
	await stageAmeliRows(tx);

	const frenchProfessions = Object.keys(FR_PROFESSIONS);
	await tx`
		CREATE TEMP TABLE ameli_professions ON COMMIT DROP AS
		SELECT DISTINCT t.ameli_code, ls.profession_code
		FROM directory.taxonomy_ameli_specialties t
		JOIN directory.taxonomy_listing_slugs ls ON ls.listing_slug = t.listing_slug
		WHERE ls.profession_code = ANY (${frenchProfessions}::text[])
	`;
	await tx`
		CREATE TEMP TABLE ameli_compatible ON COMMIT DROP AS
		SELECT DISTINCT ameli_code, listing_slug FROM directory.taxonomy_ameli_specialties
	`;
	await tx`
		CREATE TEMP TABLE ameli_address_people ON COMMIT DROP AS
		WITH keyed AS (
			SELECT p.id, p.national_id, p.profession_code, p.listing_slug, p.status,
				directory.match_key(p.last_name_source) AS last_key,
				directory.match_key(p.first_name_source) AS first_key
			FROM directory.practitioners p
			WHERE p.country = 'FR' AND p.id_scheme = 'RPPS' AND p.status <> 'removed'
		),
		placed AS (
			SELECT DISTINCT a.practitioner_id
			FROM directory.activities a
			JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			WHERE a.removed_at IS NULL AND a.source = 'ans'
		)
		SELECT k.*, (pl.practitioner_id IS NOT NULL) AS placed,
			(x.national_id IS NOT NULL) AS suppressed
		FROM keyed k
		LEFT JOIN placed pl ON pl.practitioner_id = k.id
		LEFT JOIN directory.suppressions x
			ON x.country = 'FR' AND x.id_scheme = 'RPPS' AND x.national_id = k.national_id
		WHERE k.last_key <> '' AND k.first_key <> ''
	`;
	await tx`ALTER TABLE ameli_address_people ADD PRIMARY KEY (id)`;
	await tx`CREATE INDEX ON ameli_address_people (last_key, first_key, profession_code)`;
	await tx`ANALYZE ameli_address_people`;
	await buildAmeliPracticeVerdicts(tx, ctx.professions);

	// One row per practitioner and street address of their rows (a specialty compatible with their
	// listing), with Ameli's phone there when its rows agree.
	await tx`
		CREATE TEMP TABLE ameli_practices ON COMMIT DROP AS
		SELECT x.*, x.place_code || ':' || x.address_key AS site_key,
			x.national_id || ':' || x.place_code || ':' || x.address_key AS activity_key
		FROM (
			SELECT v.practitioner_id, p.national_id, ra.place_id, pl.code AS place_code,
				coalesce(ra.address_key, '') AS address_key,
				min(ra.address_line) AS address_line, min(ra.address_complement) AS address_complement,
				min(ra.postcode) AS postcode, min(ra.city) AS city,
				CASE WHEN count(DISTINCT ra.phone) = 1 THEN min(ra.phone) END AS phone
			FROM ameli_practice_verdicts v
			JOIN ameli_address_people p ON p.id = v.practitioner_id
			JOIN run_ameli ra ON ra.last_key = p.last_key AND ra.first_key = p.first_key
				AND ra.address_line IS NOT NULL
			JOIN ameli_compatible t ON t.ameli_code = ra.specialty_code
				AND t.listing_slug = p.listing_slug
			JOIN directory.places pl ON pl.id = ra.place_id
			WHERE v.verdict = 'published'
			GROUP BY v.practitioner_id, p.national_id, ra.place_id, pl.code,
				coalesce(ra.address_key, '')
		) x
	`;
	await tx`ALTER TABLE ameli_practices ADD PRIMARY KEY (activity_key)`;
	await tx`ANALYZE ameli_practices`;

	const sites = await tx<Returned>`
		WITH src AS (
			SELECT site_key, place_id, place_code,
				min(address_line) AS address_line, min(address_complement) AS address_complement,
				min(postcode) AS postcode, min(city) AS city
			FROM ameli_practices
			GROUP BY site_key, place_id, place_code
		)
		INSERT INTO directory.sites AS s (
			source, source_key, kind, address_line, address_complement, postcode, commune_code,
			commune_label, country_code, place_id, address_hash, source_hash, source_seen_at
		)
		SELECT ${FR_AMELI_SOURCE}, src.site_key, 'office', src.address_line, src.address_complement,
			src.postcode, src.place_code, src.city, 'FR', src.place_id,
			md5(concat_ws('|', src.address_line, src.postcode, src.place_code, src.place_id)),
			md5(concat_ws('|', 'office', src.address_line, src.address_complement, src.postcode,
				src.place_code, src.city, src.place_id)),
			now()
		FROM src
		ON CONFLICT (source, source_key) DO UPDATE SET
			kind = excluded.kind,
			address_line = excluded.address_line,
			address_complement = excluded.address_complement,
			postcode = excluded.postcode,
			commune_code = excluded.commune_code,
			commune_label = excluded.commune_label,
			country_code = excluded.country_code,
			-- Same address: keep the place and point geocoding gave it.
			place_id = CASE WHEN s.address_hash IS DISTINCT FROM excluded.address_hash
				THEN excluded.place_id ELSE coalesce(s.place_id, excluded.place_id) END,
			location = CASE WHEN s.address_hash IS DISTINCT FROM excluded.address_hash
				THEN NULL ELSE s.location END,
			geo_precision = CASE WHEN s.address_hash IS DISTINCT FROM excluded.address_hash
				THEN NULL ELSE s.geo_precision END,
			geo_source = CASE WHEN s.address_hash IS DISTINCT FROM excluded.address_hash
				THEN NULL ELSE s.geo_source END,
			geo_label = CASE WHEN s.address_hash IS DISTINCT FROM excluded.address_hash
				THEN NULL ELSE s.geo_label END,
			geo_address_line = CASE WHEN s.address_hash IS DISTINCT FROM excluded.address_hash
				THEN NULL ELSE s.geo_address_line END,
			address_hash = excluded.address_hash,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE s.source_hash IS DISTINCT FROM excluded.source_hash OR s.removed_at IS NOT NULL
		RETURNING s.id, (xmax = 0) AS inserted
	`;

	const activities = await tx<Returned>`
		INSERT INTO directory.activities AS a (
			practitioner_id, site_id, source, source_key, practice_kind, ameli_phone, source_hash,
			source_seen_at
		)
		SELECT x.practitioner_id, s.id, ${FR_AMELI_SOURCE}, x.activity_key, 'office', x.phone,
			md5(concat_ws('|', s.id, 'office', x.phone)), now()
		FROM ameli_practices x
		JOIN directory.sites s ON s.source = ${FR_AMELI_SOURCE} AND s.source_key = x.site_key
		ON CONFLICT (source, source_key) DO UPDATE SET
			site_id = excluded.site_id,
			practice_kind = excluded.practice_kind,
			ameli_phone = excluded.ameli_phone,
			source_hash = excluded.source_hash,
			source_seen_at = excluded.source_seen_at,
			removed_at = NULL,
			updated_at = now()
		WHERE a.source_hash IS DISTINCT FROM excluded.source_hash OR a.removed_at IS NOT NULL
		RETURNING a.id, (xmax = 0) AS inserted
	`;

	// No longer matched: the activity goes, and its site with its last one (`recomputeDerived`).
	const removed = await tx<{ site_id: number | null }[]>`
		UPDATE directory.activities a SET removed_at = now(), updated_at = now()
		WHERE a.source = ${FR_AMELI_SOURCE} AND a.removed_at IS NULL
			AND NOT EXISTS (SELECT 1 FROM ameli_practices x WHERE x.activity_key = a.source_key)
		RETURNING a.site_id
	`;

	const verdicts = await tx<{ profession_code: string; verdict: string; count: number }[]>`
		SELECT profession_code, verdict, count(*)::integer AS count
		FROM ameli_practice_verdicts
		GROUP BY 1, 2
		ORDER BY 1, 2
	`;
	const leftOut = { ...EMPTY.leftOut };
	const byProfession: Record<string, number> = {};
	let candidates = 0;
	for (const row of verdicts) {
		candidates += row.count;
		if (row.verdict === "published") {
			byProfession[row.profession_code] = (byProfession[row.profession_code] ?? 0) + row.count;
		} else {
			const reason = row.verdict as keyof typeof leftOut;
			leftOut[reason] += row.count;
		}
	}
	return {
		skipped: false,
		candidates,
		published: Object.values(byProfession).reduce((sum, count) => sum + count, 0),
		byProfession,
		leftOut,
		sites: split(sites),
		activities: split(activities),
		removed: removed.length,
		ids: [
			...sites.map((row) => row.id),
			...removed.flatMap((row) => (row.site_id === null ? [] : [row.site_id])),
		],
	};
}

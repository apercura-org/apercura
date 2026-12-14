import {
	GOTLAND_MUNICIPALITY,
	LT_CITY_MUNICIPALITIES,
	LV_STATE_CITIES,
	OSLO_MUNICIPALITY,
} from "@apercura/core/country";
import {
	DUTY_INFO,
	DUTY_MARKETS,
	dutyBoardWindow,
	dutyInfoChecked,
	dutyInfoOf,
	dutyPharmacyListingOf,
} from "@apercura/core/duty";
import { FR_ESTABLISHMENT_LISTING_SLUGS } from "@apercura/core/taxonomy";
import type { Sql } from "@apercura/db";
import { EE_TOWN_CODES, REGION_LISTING_MARKETS } from "~/lib/places";

/*
 * The sitemaps' queries, without the cache: the sitemap routes run them through the cached
 * functions of `./sitemap`, the cache warm-up (`jobs:tick warm`, outside Next.js) directly, so
 * both walk the same URLs.
 *
 * Sitemaps are built from the read models: only indexable, canonical URLs that answer 200,
 * with `lastmod` = the content's last change. Each kind is split in chunks by id range (ids
 * `[k * 20,000, (k + 1) * 20,000)`), so a chunk never holds more than 20,000 URLs and keeps
 * its URLs as the data grows. Each market has its own files (`/sitemaps/{market}/…`): a
 * chunk counts and lists one market's rows only, as internal (French) paths that the routes
 * turn into the market's public paths (`marketPagePath`).
 */

export const SITEMAP_CHUNK = 20_000;

/**
 * `gardes`: the pages of on-duty pharmacies. Every market's hub; where a rota is read, the
 * departments and communes with a pharmacy on duty now or on a day the page shows (rendered for
 * each request, so the cache warm-up leaves them out, `WARM_KIND_ORDER`); elsewhere, in a market
 * with pharmacy pages, the guide pages of the departments, regions and communes with at least one
 * pharmacy page.
 */
export const SITEMAP_KINDS = ["praticiens", "listes", "lieux", "etablissements", "gardes"] as const;
export type SitemapKind = (typeof SITEMAP_KINDS)[number];

/**
 * The markets with sitemaps, by the path segment of each indexed language: one per market, and
 * Switzerland's three (`ch`, `ch-fr`, `ch-it`) and Belgium's two (`be`, `be-fr`), each the same pages at
 * its own paths. A market
 * missing here has no sitemap at all: its chunks are dropped (`inEveryLanguage`).
 */
export const SITEMAP_MARKETS = [
	"fr",
	"at",
	"gb",
	"cz",
	"es",
	"it",
	"de",
	"ch",
	"ch-fr",
	"ch-it",
	"ee",
	"pl",
	"no",
	"ie",
	"fi",
	"lt",
	"si",
	"cy",
	"lv",
	"se",
	"mt",
	"hr",
	"nl",
	"be",
	"be-fr",
	"dk",
	"sk",
	"is",
] as const;
export type SitemapMarket = (typeof SITEMAP_MARKETS)[number];

/** The country a sitemap segment lists (`ch-fr` → `CH`). */
export const sitemapCountryOf = (market: SitemapMarket) => market.slice(0, 2).toUpperCase();

/**
 * The chunks of the market of one country (`lower(country)` in SQL), in each of its languages:
 * Switzerland's under `ch`, `ch-fr` and `ch-it`.
 */
export function inEveryLanguage(chunks: readonly SitemapChunk[]): SitemapChunk[] {
	return chunks.flatMap((chunk) =>
		SITEMAP_MARKETS.filter((market) => market.slice(0, 2) === chunk.market).map((market) => ({
			...chunk,
			market,
		})),
	);
}

/** A non-empty chunk of a market: its latest change and how many URLs it lists. */
export type SitemapChunk = {
	market: SitemapMarket;
	kind: SitemapKind;
	chunk: number;
	lastmod: string;
	urls: number;
};
/** A path (internal French form, no locale prefix) and its last change (ISO date). */
export type SitemapEntry = { path: string; lastmod: string };

/** Lithuania's city municipalities' cities, as an SQL list of settlement codes. */
const LT_CITY_CODES = Object.keys(LT_CITY_MUNICIPALITIES)
	.map((code) => `'${code}'`)
	.join(", ");

/**
 * The cities whose page is their department's (Paris, Wien, Germany's kreisfreie Städte, whose
 * Gemeinde code is their Kreis's and `000`, Estonia's towns that are a municipality, whose
 * settlement code is the municipality's, Poland's cities with powiat rights, whose powiat is
 * numbered from 61, Lithuania's city municipalities' cities, Latvia's state cities,
 * Oslo and Gotland, a county's only municipality) never get a URL of their own.
 */
const NOT_CITY = (alias: string) =>
	`NOT (${alias}.country = 'FR' AND ${alias}.code = '75056') AND NOT (${alias}.country = 'AT' AND ${alias}.code = '90001') AND NOT (${alias}.country = 'DE' AND ${alias}.kind = 'commune' AND ${alias}.code LIKE '_____000') AND NOT (${alias}.country = 'EE' AND ${alias}.kind = 'commune' AND ${alias}.code IN (${EE_TOWN_CODES})) AND NOT (${alias}.country = 'PL' AND ${alias}.kind = 'commune' AND substr(${alias}.code, 3, 1) IN ('6', '7', '8', '9')) AND NOT (${alias}.country = 'NO' AND ${alias}.kind = 'commune' AND ${alias}.code = '${OSLO_MUNICIPALITY}') AND NOT (${alias}.country = 'FI' AND ${alias}.kind = 'commune' AND ${alias}.code = '091') AND NOT (${alias}.country = 'LT' AND ${alias}.kind = 'commune' AND ${alias}.code IN (${LT_CITY_CODES})) AND NOT (${alias}.country = 'LV' AND ${alias}.kind = 'commune' AND ${alias}.code IN (${LV_STATE_CITIES.map((code) => `'${code}'`).join(", ")})) AND NOT (${alias}.country = 'SE' AND ${alias}.kind = 'commune' AND ${alias}.code = '${GOTLAND_MUNICIPALITY}')`;

/**
 * A French establishment's own page of FINESS+ (#323), by its read model's row (`alias`, a
 * `practitioner_pages` row): its URL is `/etablissement/{slug}`, listed among the establishments,
 * never among the practitioners.
 */
const ESTABLISHMENT_PAGE = (alias: string) =>
	`(${alias}.country = 'FR' AND coalesce(${alias}.listing_slug, '') IN (${FR_ESTABLISHMENT_LISTING_SLUGS.map((slug) => `'${slug}'`).join(", ")}))`;

/**
 * The establishment pages, one row per page and indexed practitioner or establishment (`id` the
 * site that holds the slug, `country`, `slug`, `updated_at`): a place with a slug where a
 * practitioner (or the establishment itself) with an indexed page works, and an establishment of
 * FINESS+ whose slug a registry site holds (its page from before #323, with no indexed
 * practitioner left there).
 */
const ESTABLISHMENT_PAGES = `
	SELECT s.id, s.slug, pg.country, greatest(s.updated_at, pg.content_updated_at) AS updated_at
	FROM directory.sites s
	JOIN directory.activities a ON a.site_id = s.id AND a.removed_at IS NULL AND NOT a.hidden
		AND a.practice_kind IN ('office', 'health_center', 'hospital')
	JOIN directory.practitioner_pages pg ON pg.practitioner_id = a.practitioner_id AND pg.indexable
	WHERE s.slug IS NOT NULL AND s.removed_at IS NULL
	UNION ALL
	SELECT s.id, s.slug, pg.country, greatest(s.updated_at, pg.content_updated_at)
	FROM directory.practitioner_pages pg
	JOIN directory.sites s ON s.slug = pg.slug AND s.removed_at IS NULL
	WHERE pg.indexable AND ${ESTABLISHMENT_PAGE("pg")}
`;

/**
 * Non-empty chunks of every kind and market, with the latest change in each, once per language of
 * a market of several (`inEveryLanguage`).
 */
export async function selectSitemapChunks(
	sql: Sql,
	/** The instant the duty pages are indexed at (UTC ms): the real time, or a test clock. */
	now: number = Date.now(),
): Promise<SitemapChunk[]> {
	const chunks = await sql<SitemapChunk[]>`
		SELECT lower(country) AS market, 'praticiens' AS kind,
			practitioner_id / ${SITEMAP_CHUNK} AS chunk,
			to_char(max(content_updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS lastmod,
			count(*)::integer AS urls
		FROM directory.practitioner_pages pg WHERE indexable AND NOT ${sql.unsafe(ESTABLISHMENT_PAGE("pg"))}
		GROUP BY 1, 3
		UNION ALL
		SELECT lower(lp.country), 'listes', lp.id / ${SITEMAP_CHUNK},
			to_char(max(lp.content_updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
			count(*)::integer
		FROM directory.landing_pages lp
		LEFT JOIN directory.places p ON p.id = lp.place_id
		WHERE lp.indexable AND (p.id IS NULL OR (${sql.unsafe(NOT_CITY("p"))}))
		GROUP BY 1, 3
		UNION ALL
		SELECT lower(lp.country), 'lieux', lp.place_id / ${SITEMAP_CHUNK},
			to_char(max(lp.content_updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
			count(DISTINCT lp.place_id)::integer
		FROM directory.landing_pages lp
		JOIN directory.places p ON p.id = lp.place_id AND ${sql.unsafe(NOT_CITY("p"))}
		WHERE lp.indexable
		GROUP BY 1, 3
		UNION ALL
		SELECT lower(e.country), 'etablissements', e.id / ${SITEMAP_CHUNK},
			to_char(max(e.updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
			count(DISTINCT e.id)::integer
		FROM (${sql.unsafe(ESTABLISHMENT_PAGES)}) e
		GROUP BY 1, 3
		ORDER BY 1 DESC, 2, 3
	`;
	return inEveryLanguage([...chunks, ...(await selectDutyChunks(sql, now))]);
}

/**
 * The window in which a market's duty page is indexed at `now` (`hasDutyAhead`): a slot on at
 * `now`, or one starting before the end of the last local day a page shows.
 */
function dutyIndexWindow(country: string, now: number) {
	const market = DUTY_MARKETS[country];
	if (!market) return null;
	// ISO strings: the app's client does not fetch the types a Date parameter needs.
	return {
		from: new Date(now).toISOString(),
		to: new Date(dutyBoardWindow(now, market.timeZone).to).toISOString(),
	};
}

/**
 * The live pages of on-duty pharmacies of one market at `now`, as internal paths: the market's
 * own (`/pharmacie-de-garde`), each department's and each commune's with a duty ahead, `lastmod`
 * the latest reading of their rota (`fetched_at`).
 */
function selectLiveDutyEntries(sql: Sql, country: string, now: number): Promise<SitemapEntry[]> {
	const window = dutyIndexWindow(country, now);
	if (!window) return Promise.resolve([]);
	return sql<SitemapEntry[]>`
		WITH ahead AS (
			SELECT d.place_id, d.fetched_at
			FROM directory.pharmacy_duty d
			WHERE d.country = ${country} AND d.ends_at > ${window.from}::timestamptz
				AND d.starts_at < ${window.to}::timestamptz
		)
		SELECT path, to_char(max(fetched_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS lastmod
		FROM (
			SELECT '/pharmacie-de-garde' AS path, a.fetched_at, 0 AS rank, '' AS slug
			FROM ahead a
			UNION ALL
			SELECT '/pharmacie-de-garde/' || dp.slug, a.fetched_at, 1, dp.slug
			FROM ahead a
			JOIN directory.places p ON p.id = a.place_id
			JOIN directory.places dp ON dp.country = p.country AND dp.kind = 'department'
				AND dp.code = p.department_code AND dp.removed_at IS NULL
			UNION ALL
			SELECT '/pharmacie-de-garde/' || dp.slug || '/' || p.slug, a.fetched_at, 2,
				dp.slug || '/' || p.slug
			FROM ahead a
			JOIN directory.places p ON p.id = a.place_id AND p.kind = 'commune'
				AND p.removed_at IS NULL AND (${sql.unsafe(NOT_CITY("p"))})
			JOIN directory.places dp ON dp.country = p.country AND dp.kind = 'department'
				AND dp.code = p.department_code AND dp.removed_at IS NULL
		) pages
		GROUP BY path, rank, slug
		ORDER BY rank, slug
	`;
}

/**
 * The guide pages of one market (`dutyPlaceLevel`: no rota read there, pharmacy pages): each
 * department, region and commune with at least one pharmacy page, outside the departments a rota
 * covers, `lastmod` its pharmacies' last change or the registry's check, the later. The hub's
 * own `lastmod`: the market's pharmacies' last change or the registry's check.
 */
async function selectGuideDutyEntries(
	sql: Sql,
	country: string,
	checked: string,
): Promise<{ hub: string; entries: SitemapEntry[] }> {
	const listingSlug = dutyPharmacyListingOf(country);
	const market = DUTY_MARKETS[country];
	// A rota that covers the whole market (Cyprus's) leaves no guide page below the hub.
	if (!listingSlug || (market && !market.departments)) return { hub: checked, entries: [] };
	const covered = [...(market?.departments ?? [])];
	const regions = REGION_LISTING_MARKETS.has(country);
	const entries = await sql<(SitemapEntry & { rank: number })[]>`
		SELECT path, to_char(greatest(updated, ${checked}::date) , 'YYYY-MM-DD') AS lastmod, rank
		FROM (
			SELECT '/pharmacie-de-garde' AS path, (lp.content_updated_at AT TIME ZONE 'UTC')::date AS updated,
				0 AS rank, '' AS slug
			FROM directory.landing_pages lp
			WHERE lp.country = ${country} AND lp.listing_slug = ${listingSlug} AND lp.place_id IS NULL
			UNION ALL
			SELECT '/pharmacie-de-garde/' || p.slug, (lp.content_updated_at AT TIME ZONE 'UTC')::date,
				1, p.slug
			FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id AND p.removed_at IS NULL
				AND (p.kind = 'department' OR (${regions} AND p.kind = 'region'))
			WHERE lp.country = ${country} AND lp.listing_slug = ${listingSlug}
				AND lp.practitioner_count > 0
				AND NOT (p.kind = 'department' AND p.code = ANY (${covered}::text[]))
			UNION ALL
			SELECT '/pharmacie-de-garde/' || dp.slug || '/' || p.slug,
				(lp.content_updated_at AT TIME ZONE 'UTC')::date, 2, dp.slug || '/' || p.slug
			FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id AND p.removed_at IS NULL
				AND p.kind IN ('commune', 'arrondissement') AND (${sql.unsafe(NOT_CITY("p"))})
			JOIN directory.places dp ON dp.country = p.country AND dp.kind = 'department'
				AND dp.code = p.department_code AND dp.removed_at IS NULL
			WHERE lp.country = ${country} AND lp.listing_slug = ${listingSlug}
				AND lp.practitioner_count > 0 AND NOT (dp.code = ANY (${covered}::text[]))
		) pages
		ORDER BY rank, slug
	`;
	const hub = entries.find((entry) => entry.rank === 0)?.lastmod ?? checked;
	return {
		hub,
		entries: entries
			.filter((entry) => entry.rank > 0)
			.map(({ path, lastmod }) => ({ path, lastmod })),
	};
}

/**
 * The indexed pages of on-duty pharmacies of one market at `now`, as internal paths: its hub
 * (always), then its live pages and its guide pages.
 */
async function selectDutyEntries(sql: Sql, country: string, now: number): Promise<SitemapEntry[]> {
	const info = dutyInfoOf(country);
	if (!info) return [];
	const checked = dutyInfoChecked(info);
	const live = await selectLiveDutyEntries(sql, country, now);
	const guide = await selectGuideDutyEntries(sql, country, checked);
	const hub = "/pharmacie-de-garde";
	return [
		live.find((entry) => entry.path === hub) ?? { path: hub, lastmod: guide.hub },
		...live.filter((entry) => entry.path !== hub),
		...guide.entries,
	];
}

/** The one chunk of duty pages of each market: its hub at least. */
async function selectDutyChunks(sql: Sql, now: number): Promise<SitemapChunk[]> {
	const chunks: SitemapChunk[] = [];
	for (const country of Object.keys(DUTY_INFO)) {
		const entries = await selectDutyEntries(sql, country, now);
		if (entries.length === 0) continue;
		chunks.push({
			market: country.toLowerCase() as SitemapMarket,
			kind: "gardes",
			chunk: 0,
			// ISO dates: the latest sorts last.
			lastmod:
				entries
					.map((entry) => entry.lastmod)
					.sort()
					.at(-1) ?? "",
			urls: entries.length,
		});
	}
	return chunks;
}

/** The URLs of one chunk of a market, ordered by id. */
export function selectSitemapEntries(
	sql: Sql,
	market: SitemapMarket,
	kind: SitemapKind,
	chunk: number,
	/** The instant the duty pages are indexed at (UTC ms): the real time, or a test clock. */
	now: number = Date.now(),
): Promise<SitemapEntry[]> {
	const from = chunk * SITEMAP_CHUNK;
	const to = from + SITEMAP_CHUNK;
	const country = sitemapCountryOf(market);
	switch (kind) {
		case "praticiens":
			return sql<SitemapEntry[]>`
				SELECT '/praticien/' || slug AS path,
					to_char(content_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS lastmod
				FROM directory.practitioner_pages pg
				WHERE indexable AND country = ${country} AND NOT ${sql.unsafe(ESTABLISHMENT_PAGE("pg"))}
					AND practitioner_id >= ${from} AND practitioner_id < ${to}
				ORDER BY practitioner_id
			`;
		case "listes":
			// The Paris and Wien cities have no listing page: their department page stands for
			// them (`/{listing}/75-paris/paris` answers 308), so they are never listed.
			return sql<SitemapEntry[]>`
				SELECT '/' || lp.listing_slug || CASE
						WHEN p.id IS NULL THEN ''
						WHEN p.kind IN ('department', 'region') THEN '/' || p.slug
						ELSE '/' || d.slug || '/' || p.slug
					END AS path,
					to_char(lp.content_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS lastmod
				FROM directory.landing_pages lp
				LEFT JOIN directory.places p ON p.id = lp.place_id
				LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
					AND d.code = p.department_code
				WHERE lp.indexable AND lp.country = ${country} AND lp.id >= ${from} AND lp.id < ${to}
					AND (p.id IS NULL OR (${sql.unsafe(NOT_CITY("p"))}))
					AND (p.id IS NULL OR p.kind IN ('department', 'region') OR d.id IS NOT NULL)
				ORDER BY lp.id
			`;
		case "lieux":
			// A place hub is indexable when at least one of its listing pages is.
			return sql<SitemapEntry[]>`
				SELECT CASE WHEN p.kind IN ('department', 'region') THEN '/annuaire/' || p.slug
						ELSE '/annuaire/' || d.slug || '/' || p.slug END AS path,
					to_char(max(lp.content_updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS lastmod
				FROM directory.landing_pages lp
				JOIN directory.places p ON p.id = lp.place_id AND (${sql.unsafe(NOT_CITY("p"))})
				LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
					AND d.code = p.department_code
				WHERE lp.indexable AND lp.country = ${country}
					AND lp.place_id >= ${from} AND lp.place_id < ${to}
					AND (p.kind IN ('department', 'region') OR d.id IS NOT NULL)
				GROUP BY p.id, p.kind, p.slug, d.slug
				ORDER BY p.id
			`;
		case "gardes":
			// One chunk per market: a market's communes with a pharmacy are far fewer than 20,000.
			return chunk === 0 ? selectDutyEntries(sql, country, now) : Promise.resolve([]);
		case "etablissements":
			return sql<SitemapEntry[]>`
				SELECT '/etablissement/' || e.slug AS path,
					to_char(max(e.updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS lastmod
				FROM (${sql.unsafe(ESTABLISHMENT_PAGES)}) e
				WHERE e.country = ${country} AND e.id >= ${from} AND e.id < ${to}
				GROUP BY e.id, e.slug
				ORDER BY e.id
			`;
	}
}

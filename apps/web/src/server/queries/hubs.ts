import "server-only";

import { PUBLIC_PRACTICE_KINDS } from "@apercura/core";
import { cacheLife, cacheTag } from "next/cache";
import { PROFILE_SHOWS_PHONE } from "~/lib/owner-phone";
import type { PhoneCount } from "~/lib/phone-reach";
import { NOT_DEPARTMENT_CITY, REGION_LISTING_MARKETS } from "~/lib/places";
import { label } from "~/lib/practitioner-view";
import type { CoverageDepartment } from "~/lib/regional-gap";
import { cacheTags } from "../cache-tags";
import { getSql, hasDatabaseUrl } from "../db";
import { placeArea } from "./place-area";
import type { PlaceRef } from "./types";

/*
 * Place hubs (`/annuaire`, `/annuaire/{dept}`, `/annuaire/{dept}/{commune}`).
 * A place's (and a market's) number of distinct practitioners is its `place_counts` row, kept
 * with the listings by `directory.refresh_landing_pages`: a Polish establishment is listed under
 * the kind of each of its places, so the sum of a place's listing counts would count it once per
 * kind it has there (#283).
 */

export type ListingCount = { listingSlug: string; practitionerCount: number; indexable: boolean };
export type PlaceCount = PlaceRef & { practitionerCount: number };
export type RegionGroup = {
	code: string;
	name: string;
	/** Slug of the region, where it has pages of its own (the UK), else empty. */
	slug: string;
	/**
	 * Distinct practitioners with a place in the region, where it has pages of its own (else 0):
	 * not the sum of its departments, which counts a practitioner with places in several of them
	 * once in each (a laboratory network's collection points across a voivodeship, #283).
	 */
	practitionerCount: number;
	departments: PlaceCount[];
};

export type DirectoryIndex = {
	available: boolean;
	regions: RegionGroup[];
	/**
	 * Distinct practitioners of the market (its `place_counts` row). Not the sum of the
	 * departments, which counts a practitioner with places in several of them once in each (an
	 * Estonian provider with sites in four municipalities), nor of its country-wide listings,
	 * which counts a Polish establishment once per kind of its places (#283).
	 */
	total: number;
};

/**
 * Departments of a market with at least one practitioner, grouped by region.
 * Austria has no regions: its Bundesländer come in one group without a name. The UK's
 * local authorities are grouped by England's regions and the other nations.
 */
export async function getDirectoryIndex(country = "FR"): Promise<DirectoryIndex> {
	"use cache";
	cacheTag(
		cacheTags.coarse.listing,
		cacheTags.coarse.place,
		cacheTags.market(country),
		cacheTags.coarse.market,
	);
	if (!hasDatabaseUrl()) {
		cacheLife("minutes");
		return { available: false, regions: [], total: 0 };
	}
	cacheLife("weeks");
	const sql = getSql();
	const [totals] = await sql<{ total: number }[]>`
		SELECT coalesce(max(practitioner_count), 0)::integer AS total
		FROM directory.place_counts
		WHERE place_id IS NULL AND country = ${country}
	`;
	const rows = await sql<
		(PlaceCount & {
			regionCode: string;
			regionName: string;
			regionSlug: string;
			regionCount: number;
		})[]
	>`
		SELECT d.id, d.kind, d.code, d.name, d.slug, d.department_code AS "departmentCode",
			pc.practitioner_count AS "practitionerCount",
			coalesce(r.code, '') AS "regionCode", coalesce(r.name, '') AS "regionName",
			coalesce(r.slug, '') AS "regionSlug", coalesce(rc.practitioner_count, 0) AS "regionCount"
		FROM directory.place_counts pc
		JOIN directory.places d ON d.id = pc.place_id AND d.kind = 'department'
			AND d.country = ${country}
		LEFT JOIN directory.places r ON r.country = d.country AND r.kind = 'region'
			AND r.code = d.region_code
		LEFT JOIN directory.place_counts rc ON rc.place_id = r.id
		-- UK authorities, Czech districts, Spanish and Italian provinces, German Kreise, Swiss
		-- districts, Estonian and Lithuanian municipalities by name (their ONS, NUTS, INE, ISTAT, AGS,
		-- BFS, EHAK and Address Register codes are no order a reader knows); Polish powiats by name, the
		-- word "powiat" set aside, among the cities with powiat rights (TERYT codes are no order either); Irish counties by name (nor are Tailte Éireann's); Slovenia's statistical regions by name (RPE codes); Swedish counties by name; Croatian counties by name.
		ORDER BY r.name,
			CASE WHEN d.country = 'PL' THEN regexp_replace(d.name, '^powiat ', '')
				WHEN d.country IN ('GB', 'CZ', 'ES', 'IT', 'DE', 'CH', 'EE', 'NO', 'IE', 'FI', 'LT', 'SI', 'CY', 'LV', 'SE', 'HR') THEN d.name ELSE d.code END
	`;
	const regions: RegionGroup[] = [];
	for (const { regionCode, regionName, regionSlug, regionCount, ...department } of rows) {
		let region = regions.at(-1);
		if (!region || region.code !== regionCode) {
			const listed = REGION_LISTING_MARKETS.has(country);
			region = {
				code: regionCode,
				name: regionName,
				slug: listed ? regionSlug : "",
				practitionerCount: listed ? (regionCount ?? 0) : 0,
				departments: [],
			};
			regions.push(region);
		}
		region.departments.push(department);
	}
	return { available: true, regions, total: totals?.total ?? 0 };
}

export type EstablishmentCount = { slug: string; name: string; practitionerCount: number };

export type PlaceHub = {
	total: number;
	listings: ListingCount[];
	/** Communes of a department (Paris: its arrondissements), or a city's arrondissements. */
	places: PlaceCount[];
	establishments: EstablishmentCount[];
};

/** What a place hub of a market lists: specialties present, sub-places and establishments. */
export async function getPlaceHub(
	country: string,
	place: PlaceRef,
	isCity: boolean,
): Promise<PlaceHub> {
	"use cache";
	cacheLife("weeks");
	cacheTag(
		cacheTags.coarse.listing,
		cacheTags.place(place.id),
		cacheTags.hub(place.id),
		cacheTags.coarse.hub,
	);
	const sql = getSql();

	const listings = await sql<ListingCount[]>`
		SELECT listing_slug AS "listingSlug", practitioner_count AS "practitionerCount", indexable
		FROM directory.landing_pages
		WHERE place_id = ${place.id}
		ORDER BY practitioner_count DESC, listing_slug
	`;
	const [counted] = await sql<{ total: number }[]>`
		SELECT practitioner_count AS total FROM directory.place_counts WHERE place_id = ${place.id}
	`;
	const total = counted?.total ?? 0;

	const places =
		place.kind === "region"
			? // A UK region: its local authorities.
				await sql<PlaceCount[]>`
					SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
						pc.practitioner_count AS "practitionerCount"
					FROM directory.place_counts pc
					JOIN directory.places p ON p.id = pc.place_id AND p.kind = 'department'
					WHERE p.country = ${country} AND p.region_code = ${place.code}
					ORDER BY pc.practitioner_count DESC, p.name, p.id
				`
			: place.kind === "department"
				? await sql<PlaceCount[]>`
					SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
						pc.practitioner_count AS "practitionerCount"
					FROM directory.place_counts pc
					JOIN directory.places p ON p.id = pc.place_id
					LEFT JOIN directory.places parent ON parent.id = p.parent_id
					WHERE p.country = ${country} AND p.department_code = ${place.code}
						AND (p.kind = 'commune' OR (p.kind = 'arrondissement'
							AND NOT (${sql.unsafe(NOT_DEPARTMENT_CITY("parent"))})))
						AND ${sql.unsafe(NOT_DEPARTMENT_CITY("p"))}
					ORDER BY pc.practitioner_count DESC, p.name, p.id
				`
				: isCity
					? await sql<PlaceCount[]>`
						SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
							pc.practitioner_count AS "practitionerCount"
						FROM directory.place_counts pc
						JOIN directory.places p ON p.id = pc.place_id
						WHERE p.parent_id = ${place.id} AND p.kind = 'arrondissement'
						ORDER BY p.code
					`
					: [];

	// The place's ids first, then the sites with a page of each (sites_page_place_idx, #225). A
	// region's hub lists the establishments placed on the region itself only, as before.
	const area = placeArea(sql, {
		placeId: place.id,
		country,
		isCity,
		departmentCode: place.kind === "department" ? place.code : null,
		regionCode: null,
	});
	const establishments = await sql<EstablishmentCount[]>`
		WITH area AS (${area})
		SELECT s.slug, coalesce(s.finess_name, s.name) AS name,
			count(DISTINCT p.id)::integer AS "practitionerCount"
		FROM area
		JOIN directory.sites s ON s.place_id = area.id AND s.slug IS NOT NULL AND s.removed_at IS NULL
		JOIN directory.activities a ON a.site_id = s.id AND a.removed_at IS NULL AND NOT a.hidden
			AND a.practice_kind IN ('hospital', 'health_center')
		-- The practitioners who work there: a French establishment's own page (#323) is not one of
		-- them, and its kind's listing links to it.
		JOIN directory.practitioners p ON p.id = a.practitioner_id AND p.indexable
			AND p.id_scheme <> 'FR-FINESS'
		GROUP BY s.slug, coalesce(s.finess_name, s.name)
		ORDER BY count(DISTINCT p.id) DESC, 2, 1
		LIMIT 24
	`;
	return {
		total,
		listings,
		places,
		establishments: establishments.map((item) => ({
			...item,
			name: label(item.name) ?? item.name,
		})),
	};
}

/** Department slugs of a market prerendered at build time. */
export async function sampleDepartmentSlugs(limit: number, country = "FR"): Promise<string[]> {
	const rows = await getSql()<{ slug: string }[]>`
		SELECT d.slug FROM directory.landing_pages lp
		JOIN directory.places d ON d.id = lp.place_id AND d.kind = 'department'
			AND d.country = ${country}
		GROUP BY d.slug
		ORDER BY sum(lp.practitioner_count) DESC, d.slug
		LIMIT ${limit}
	`;
	return rows.map((row) => row.slug);
}

export type MarketOverview = {
	available: boolean;
	/** Practitioners with an indexable page, by profession code. */
	professions: { professionCode: string; practitionerCount: number }[];
	/** The market's largest specialty listings (market-wide pages). */
	listings: ListingCount[];
	/** Date (YYYY-MM-DD, UTC) of the latest page change, the figures' date. */
	updatedAt: string | null;
};

/**
 * What a market's home shows of its directory: how many practitioners have a page, by
 * profession, and its largest listings. Read from the read models of the market only.
 */
export async function getMarketOverview(country: string, limit = 12): Promise<MarketOverview> {
	"use cache";
	cacheTag(
		cacheTags.coarse.listing,
		cacheTags.coarse.practitioner,
		cacheTags.market(country),
		cacheTags.coarse.market,
	);
	if (!hasDatabaseUrl()) {
		cacheLife("minutes");
		return { available: false, professions: [], listings: [], updatedAt: null };
	}
	cacheLife("days");
	const sql = getSql();
	const professions = await sql<{ professionCode: string; practitionerCount: number }[]>`
		SELECT payload->>'professionCode' AS "professionCode", count(*)::integer AS "practitionerCount"
		FROM directory.practitioner_pages
		WHERE indexable AND country = ${country}
		GROUP BY 1
		ORDER BY 2 DESC, 1
	`;
	const listings = await sql<ListingCount[]>`
		SELECT listing_slug AS "listingSlug", practitioner_count AS "practitionerCount", indexable
		FROM directory.landing_pages
		WHERE place_id IS NULL AND country = ${country} AND indexable
		ORDER BY practitioner_count DESC, listing_slug
		LIMIT ${limit}
	`;
	const [latest] = await sql<{ updatedAt: string | null }[]>`
		SELECT to_char(max(content_updated_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "updatedAt"
		FROM directory.practitioner_pages WHERE indexable AND country = ${country}
	`;
	return { available: true, professions, listings, updatedAt: latest?.updatedAt ?? null };
}

export type PhoneCoverage = PhoneCount & {
	/** The same count for each listing of the market, by listing slug. */
	listings: Record<string, PhoneCount>;
};

/**
 * How many of a market's indexable pages show a phone, in all and by listing: what its home
 * says of calling (`phoneReach`), and what a listing's hub promises in its description. A page
 * shows a phone when one of its public places has a number and its owner has not hidden it
 * from the published page, as the page decides (`pageShowsPhone`). Read from the tables the
 * pages are built from, as the home's register figures are (`getRegistryFigures`): their
 * indexes, not the pages' payloads, which France's half a million pages would make slow. The
 * market's pages with a phone are found once and joined (a hash join), not looked up page by
 * page: 50 ms instead of 1.1 s for Czechia's 33,000 pages. Cached like the home's figures, and
 * expired with the market's import.
 */
export async function getPhoneCoverage(country: string): Promise<PhoneCoverage> {
	"use cache";
	cacheTag(cacheTags.coarse.practitioner, cacheTags.market(country), cacheTags.coarse.market);
	if (!hasDatabaseUrl()) {
		cacheLife("minutes");
		return { pages: 0, withPhone: 0, listings: {} };
	}
	cacheLife("days");
	const sql = getSql();
	const rows = await sql<{ listingSlug: string | null; pages: number; withPhone: number }[]>`
		WITH phoned AS (
			SELECT DISTINCT a.practitioner_id
			FROM directory.activities a
			JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			JOIN directory.practitioners q ON q.id = a.practitioner_id AND q.country = ${country}
			WHERE a.removed_at IS NULL AND NOT a.hidden
				AND a.practice_kind = ANY(${[...PUBLIC_PRACTICE_KINDS]}::text[])
				-- France's Ameli phone stands in for a site the register gives none (0045).
				AND coalesce(nullif(btrim(s.phone), ''), nullif(btrim(a.ameli_phone), '')) IS NOT NULL
		)
		SELECT p.listing_slug AS "listingSlug", count(*)::integer AS pages,
			count(*) FILTER (
				WHERE ${sql.unsafe(PROFILE_SHOWS_PHONE("pr"))} AND ph.practitioner_id IS NOT NULL
			)::integer AS "withPhone"
		FROM directory.practitioners p
		LEFT JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
		LEFT JOIN phoned ph ON ph.practitioner_id = p.id
		WHERE p.country = ${country} AND p.status = 'active' AND p.indexable
			AND p.withheld_at IS NULL
		GROUP BY p.listing_slug
	`;
	const coverage: PhoneCoverage = { pages: 0, withPhone: 0, listings: {} };
	for (const row of rows) {
		coverage.pages += row.pages;
		coverage.withPhone += row.withPhone;
		if (row.listingSlug) {
			coverage.listings[row.listingSlug] = { pages: row.pages, withPhone: row.withPhone };
		}
	}
	return coverage;
}

/**
 * Every department of a market, with its region, and whether a listing slug has someone in it
 * there: where the market lists that kind of care (`regionalGap`, `lib/regional-gap.ts`). Read
 * from the listing pages, so only what an import published counts. With them, the registries of
 * the kind's published pages (their current activities' sources), whose own regions are the
 * areas a regional list covers (`listAreas`).
 *
 * Cached for days and tagged like the home's figures and the kind's hub: the import sends
 * `sitemap` with any change, so a list imported for a new region counts from its first import.
 */
export async function getListingCoverage(
	country: string,
	listingSlug: string,
): Promise<{ departments: CoverageDepartment[]; registries: string[] }> {
	"use cache";
	cacheTag(
		cacheTags.sitemap,
		cacheTags.coarse.listing,
		cacheTags.coarse.place,
		cacheTags.listing(listingSlug, null, country),
		cacheTags.market(country),
		cacheTags.coarse.market,
	);
	if (!hasDatabaseUrl()) {
		cacheLife("minutes");
		return { departments: [], registries: [] };
	}
	cacheLife("days");
	const sql = getSql();
	const registries = await sql<{ registry: string }[]>`
		SELECT DISTINCT a.source AS registry
		FROM directory.practitioner_pages pg
		JOIN directory.practitioners p ON p.id = pg.practitioner_id AND p.status = 'active'
			AND p.withheld_at IS NULL
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		WHERE pg.country = ${country} AND p.listing_slug = ${listingSlug}
		ORDER BY 1
	`;
	const departments = await sql<CoverageDepartment[]>`
		SELECT d.code, d.name, coalesce(r.code, '') AS "regionCode",
			coalesce(r.name, '') AS "regionName",
			EXISTS (
				SELECT 1 FROM directory.landing_pages lp
				WHERE lp.key = ${`${listingSlug}:`} || d.id::text AND lp.practitioner_count > 0
			) AS listed
		FROM directory.places d
		LEFT JOIN directory.places r ON r.country = d.country AND r.kind = 'region'
			AND r.code = d.region_code
		WHERE d.country = ${country} AND d.kind = 'department' AND d.removed_at IS NULL
		ORDER BY d.code
	`;
	return { departments, registries: registries.map((row) => row.registry) };
}

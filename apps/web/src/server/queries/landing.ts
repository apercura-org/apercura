import "server-only";

import { LISTING_PAGE_SIZE } from "@apercura/core";
import { publishesNewPatients } from "@apercura/core/new-patients";
import { isFrEstablishmentListingSlug } from "@apercura/core/taxonomy";
import type { Sql } from "@apercura/db";
import { cacheLife, cacheTag } from "next/cache";
import { OWNER_SHOWS_PHONE } from "~/lib/owner-phone";
import { NOT_DEPARTMENT_CITY, REGION_LISTING_MARKETS } from "~/lib/places";
import { label } from "~/lib/practitioner-view";
import { LISTED_AS_TAKING_NEW_PATIENTS } from "~/lib/slovenian-practice";
import { cacheTags } from "../cache-tags";
import { getSql, hasDatabaseUrl } from "../db";
import { type PlaceAreaScope, placeArea } from "./place-area";
import type { LandingPayload, PlaceRef, PractitionerLink } from "./types";

export type LandingRow = {
	id: number;
	key: string;
	practitionerCount: number;
	indexable: boolean;
	payload: LandingPayload;
	/** YYYY-MM-DD (UTC) of the last content change. */
	updatedAt: string;
};

export type ListedPractitioner = PractitionerLink & {
	billingSector: string | null;
	optam: string | null;
	carteVitale: boolean | null;
	practiceKind: string;
	/** The place listed: what its owner states of it is read by it. */
	siteId: number;
	siteName: string | null;
	addressLine: string | null;
	postcode: string | null;
	placeName: string | null;
	/**
	 * E.164 phone of the place listed, when the registry publishes one and the page's owner has not
	 * hidden it: the row's next step.
	 */
	phone: string | null;
	/** Establishment page of the place listed (FINESS establishments only). */
	establishmentSlug: string | null;
	/**
	 * Slovenia: whether the doctor takes new patients at one of their practices, as the insurer's
	 * list says (`mode_code`); null elsewhere and when no list says.
	 */
	acceptsNewPatients?: boolean | null;
};

export type NearbyPlace = PlaceRef & {
	practitionerCount: number;
	indexable: boolean;
	departmentSlug: string;
};

export type EstablishmentLink = { slug: string; name: string; practitionerCount: number };

export type LandingPage = {
	landing: LandingRow;
	rows: ListedPractitioner[];
	/** Other places of the same listing: communes of the department, or the nearest communes. */
	nearby: NearbyPlace[];
	establishments: EstablishmentLink[];
};

export type LandingScope = {
	/** Market of the page (`FR`, `AT`): listings never mix markets. */
	country: string;
	listingSlug: string;
	/** Null for the market-wide specialty hub. */
	place: PlaceRef | null;
	/** Lyon and Marseille (and, through its Bundesland, Wien): the city groups its arrondissements. */
	isCity: boolean;
	page: number;
};

/**
 * Markets whose activities carry a listing of their own (`activities.listing_slug`, which
 * `directory.refresh_landing_pages` reads first): a Polish establishment's places are listed by
 * their own kinds, a laboratory network's GP clinic among the GP clinics and its collection points
 * among the laboratories (#283). Every other market lists an activity under its practitioner's
 * listing, with the query it always had.
 */
const SITE_LISTING_MARKETS: ReadonlySet<string> = new Set(["PL"]);

/** The condition that an activity `a` of practitioner `p` is listed under `listingSlug`. */
function listedUnder(sql: Sql, country: string, listingSlug: string) {
	return SITE_LISTING_MARKETS.has(country)
		? sql`p.listing_slug IS NOT NULL AND coalesce(a.listing_slug, p.listing_slug) = ${listingSlug}`
		: sql`p.listing_slug = ${listingSlug}`;
}

/**
 * One page of a listing (`listing slug x place`): the read-model row from
 * `landing_pages` (null when the listing has no practitioner there), its
 * practitioners in alphabetical order, nearby places and establishments.
 * Without a database (a build without one: CI's, the Docker image's), null with a short cache
 * life, as the hubs' queries (`hasDatabaseUrl`): the duty hubs of every market, which have no
 * URL param to keep out of the build, read it when they are prerendered.
 */
export async function getLandingPage(scope: LandingScope): Promise<LandingPage | null> {
	"use cache";
	const { country, listingSlug, place, isCity, page } = scope;
	cacheTag(cacheTags.coarse.listing, cacheTags.listing(listingSlug, place?.id ?? null, country));
	if (!hasDatabaseUrl()) {
		cacheLife("minutes");
		return null;
	}
	// Lists and counts of neighbours change with other pages: refreshed weekly at
	// most, and at once when this listing's members change (its tag).
	cacheLife("weeks");
	const sql = getSql();

	const key = `${listingSlug}:${place?.id ?? country.toLowerCase()}`;
	const [landing] = await sql<LandingRow[]>`
		SELECT id, key, practitioner_count AS "practitionerCount", indexable, payload,
			to_char(content_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "updatedAt"
		FROM directory.landing_pages WHERE key = ${key}
	`;
	if (!landing) return null;

	const offset = (page - 1) * LISTING_PAGE_SIZE;
	// The France-wide hub links to departments; it does not list practitioners.
	const rows =
		!place || offset >= landing.practitionerCount
			? []
			: await sql<ListedPractitioner[]>`
				WITH area AS (${placeArea(sql, areaOf(country, place, isCity))}),
				members AS (
					SELECT DISTINCT ON (p.id) p.id, p.slug, p.title_code, p.civility_code, p.first_name,
						p.last_name, p.listing_slug, p.billing_sector, p.optam, p.carte_vitale,
						a.practice_kind, s.id AS site_id, s.name AS site_name,
						coalesce(s.geo_address_line, s.address_line) AS address_line, s.postcode,
						-- Without a registry phone, the practitioner's Ameli phone at that address (#290).
						coalesce(s.phone, a.ameli_phone) AS phone, s.slug AS establishment_slug,
						-- The town the address writes, as the page prints it (a post office, a settlement, a
						-- woonplaats, a post town), else its municipality.
						directory.address_town(s.country_code, s.commune_label, pl.name) AS place_name
					FROM directory.practitioners p
					JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
						AND NOT a.hidden AND a.practice_kind IN ('office', 'health_center', 'hospital')
					JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
					JOIN area ON area.id = s.place_id
					JOIN directory.places pl ON pl.id = s.place_id
					WHERE p.indexable AND ${listedUnder(sql, country, listingSlug)} AND p.country = ${country}
					ORDER BY p.id, a.is_primary DESC, a.id
				)
				SELECT id, slug, title_code AS "titleCode", civility_code AS "civilityCode",
					first_name AS "firstName", last_name AS "lastName", listing_slug AS "listingSlug",
					billing_sector AS "billingSector", optam, carte_vitale AS "carteVitale",
					practice_kind AS "practiceKind", site_id AS "siteId", site_name AS "siteName", address_line AS "addressLine",
					postcode, place_name AS "placeName",
					-- Unless the page's owner hid it (OWNER_SHOWS_PHONE), read for the rows listed only.
					CASE WHEN ${sql.unsafe(OWNER_SHOWS_PHONE("members.id"))} THEN phone END AS phone,
					establishment_slug AS "establishmentSlug",
					CASE WHEN ${publishesNewPatients(country)}
						THEN ${sql.unsafe(LISTED_AS_TAKING_NEW_PATIENTS("members.id"))}
					END AS "acceptsNewPatients"
				FROM members
				ORDER BY directory.text_norm(last_name), directory.text_norm(first_name), id
				LIMIT ${LISTING_PAGE_SIZE} OFFSET ${offset}
			`;
	for (const row of rows) {
		cacheTag(cacheTags.practitioner(row.id));
		row.siteName = label(row.siteName);
		row.addressLine = label(row.addressLine);
	}

	const nearby = await nearbyPlaces(country, listingSlug, place);
	const establishments =
		// An establishments' listing (#323) lists the establishments themselves.
		(
			place && !isFrEstablishmentListingSlug(listingSlug)
				? await establishmentsOf(country, listingSlug, place, isCity)
				: []
		).map((item) => ({ ...item, name: label(item.name) ?? item.name }));
	return { landing, rows, nearby, establishments };
}

/**
 * Places a listing page links to: every commune of the department (by count),
 * the eight nearest communes of a commune (nearest first, as the page lists them, #352), the
 * local authorities of a UK region, or the departments of the market (the UK: its regions and
 * nations).
 */
async function nearbyPlaces(
	country: string,
	listingSlug: string,
	place: PlaceRef | null,
): Promise<NearbyPlace[]> {
	const sql = getSql();
	if (!place) {
		const kind = REGION_LISTING_MARKETS.has(country) ? "region" : "department";
		return sql<NearbyPlace[]>`
			SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
				lp.practitioner_count AS "practitionerCount", lp.indexable, p.slug AS "departmentSlug"
			FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id AND p.kind = ${kind}
				AND p.country = ${country}
			WHERE lp.listing_slug = ${listingSlug}
			ORDER BY ${kind === "region" ? sql`p.name` : sql`p.code`}
		`;
	}
	if (place.kind === "region") {
		return sql<NearbyPlace[]>`
			SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
				lp.practitioner_count AS "practitionerCount", lp.indexable, p.slug AS "departmentSlug"
			FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id AND p.kind = 'department'
				AND p.country = ${country}
			WHERE lp.listing_slug = ${listingSlug} AND p.region_code = ${place.code}
			ORDER BY lp.practitioner_count DESC, p.name, p.id
		`;
	}
	if (place.kind === "department") {
		return sql<NearbyPlace[]>`
			SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
				lp.practitioner_count AS "practitionerCount", lp.indexable,
				${place.slug} AS "departmentSlug"
			FROM directory.landing_pages lp
			JOIN directory.places p ON p.id = lp.place_id AND p.kind IN ('commune', 'arrondissement')
				AND p.country = ${country}
			-- Paris, Wien, Praha, Germany's kreisfreie Städte and Poland's cities with powiat rights
			-- have no city page of their own: the
			-- link would redirect back here.
			WHERE lp.listing_slug = ${listingSlug} AND p.department_code = ${place.code}
				AND ${sql.unsafe(NOT_DEPARTMENT_CITY("p"))}
			ORDER BY lp.practitioner_count DESC, p.name, p.id
			LIMIT 40
		`;
	}
	return sql<NearbyPlace[]>`
		SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code AS "departmentCode",
			lp.practitioner_count AS "practitionerCount", lp.indexable, d.slug AS "departmentSlug"
		FROM directory.places origin
		JOIN directory.landing_pages lp ON lp.listing_slug = ${listingSlug}
		JOIN directory.places p ON p.id = lp.place_id AND p.kind IN ('commune', 'arrondissement')
			AND p.id <> origin.id AND p.country = origin.country
			AND ${sql.unsafe(NOT_DEPARTMENT_CITY("p"))}
			AND (origin.parent_id IS NULL OR p.id <> origin.parent_id)
			AND (p.parent_id IS NULL OR p.parent_id <> origin.id)
		JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE origin.id = ${place.id} AND origin.centroid IS NOT NULL AND p.centroid IS NOT NULL
		ORDER BY p.centroid <-> origin.centroid, p.id
		LIMIT 8
	`;
}

/** The places a listing page of `place` lists the practitioners of (`placeArea`). */
function areaOf(country: string, place: PlaceRef, isCity: boolean): PlaceAreaScope {
	return {
		placeId: place.id,
		country,
		isCity,
		departmentCode: place.kind === "department" ? place.code : null,
		// A region lists the practices of its places (a UK region: its local authorities').
		regionCode: place.kind === "region" ? place.code : null,
	};
}

/** Establishments (hospitals, health centres) where the listing's practitioners work in the place. */
async function establishmentsOf(
	country: string,
	listingSlug: string,
	place: PlaceRef,
	isCity: boolean,
): Promise<EstablishmentLink[]> {
	const sql = getSql();
	// A region's listing links to the establishments placed on the region itself only.
	const area = placeArea(sql, { ...areaOf(country, place, isCity), regionCode: null });
	return sql<EstablishmentLink[]>`
		WITH area AS (${area})
		SELECT s.slug, coalesce(s.finess_name, s.name) AS name,
			count(DISTINCT p.id)::integer AS "practitionerCount"
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			AND NOT a.hidden AND a.practice_kind IN ('hospital', 'health_center')
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL AND s.slug IS NOT NULL
		JOIN area ON area.id = s.place_id
		WHERE p.indexable AND p.listing_slug = ${listingSlug} AND p.country = ${country}
		GROUP BY s.slug, coalesce(s.finess_name, s.name)
		ORDER BY count(DISTINCT p.id) DESC, 2, 1
		LIMIT 12
	`;
}

/** Listing x place pairs of a market prerendered at build time (largest pages first). */
export async function sampleLandingParams(limit: number, country = "FR") {
	return getSql()<{ listingSlug: string; departmentSlug: string; placeSlug: string | null }[]>`
		SELECT lp.listing_slug AS "listingSlug",
			CASE WHEN p.kind IN ('department', 'region') THEN p.slug ELSE d.slug END AS "departmentSlug",
			CASE WHEN p.kind IN ('department', 'region') THEN NULL ELSE p.slug END AS "placeSlug"
		FROM directory.landing_pages lp
		JOIN directory.places p ON p.id = lp.place_id
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE lp.indexable AND lp.country = ${country}
		ORDER BY lp.practitioner_count DESC, lp.id
		LIMIT ${limit}
	`;
}

/** Specialty hubs of a market prerendered at build time. */
export async function sampleListingSlugs(limit: number, country = "FR"): Promise<string[]> {
	const rows = await getSql()<{ slug: string }[]>`
		SELECT listing_slug AS slug FROM directory.landing_pages
		WHERE place_id IS NULL AND indexable AND country = ${country}
		ORDER BY practitioner_count DESC, listing_slug
		LIMIT ${limit}
	`;
	return rows.map((row) => row.slug);
}

import "server-only";

import { countryAdapter } from "@apercura/core/country";
import { cacheLife, cacheTag } from "next/cache";
import { REGION_LISTING_MARKETS } from "~/lib/places";
import type { PractitionerKey } from "~/lib/practitioner-key";
import { PLACES_SHOWN, siteViews } from "~/lib/practitioner-view";
import { bookingEnabled } from "../booking/config";
import { cacheTags } from "../cache-tags";
import { getSql } from "../db";
import { structuresEnabled } from "../structures/config";
import type { PlaceRef, PractitionerLink, PractitionerPayload } from "./types";

export type PractitionerPage = {
	practitionerId: number;
	slug: string;
	indexable: boolean;
	/** Date (YYYY-MM-DD, UTC) the page's facts last changed in the sources. */
	updatedAt: string;
	payload: PractitionerPayload;
	/** Primary commune or arrondissement, and its department. */
	commune: PlaceRef | null;
	department: PlaceRef | null;
	/** Which listing pages of the breadcrumb trail exist (no link to a 404); `country` is the market-wide one. */
	listings: { country: boolean; department: boolean; commune: boolean };
	/** The next six practitioners of the same listing in the commune (ring by md5(RPPS)). */
	neighbours: PractitionerLink[];
	/**
	 * The places of care the page does not show in full (after the first `PLACES_SHOWN`), by
	 * region (a department where the market has no regional listings) and by the listing they
	 * are in there: a laboratory network's 830 collection points in sixteen lines (#283).
	 */
	otherPlaces: OtherPlaces[];
	/**
	 * Online booking: open when the practitioner has an open agenda, FEATURE_BOOKING is on and
	 * the practitioner's market supports booking (never in Austria).
	 * `nextFreeAt` (ISO instant) is the denormalized next free slot, read in `timeZone`. The
	 * booking module revalidates the page's tag whenever either changes.
	 */
	booking: { open: boolean; nextFreeAt: string | null; timeZone: string | null };
	/**
	 * Where its places' map points come from, when a source of its own gives them (Spain's
	 * regional lists and CartoCiudad: `sites.geo_source`, #329): credited on the page.
	 */
	pointSources: string[];
};

/** Places of care of a page in one region (or department) and one listing. */
export type OtherPlaces = {
	placeId: number;
	placeName: string;
	placeSlug: string;
	listingSlug: string | null;
	siteCount: number;
	/** The listing has a page there (`landing_pages`): the line links to it. */
	listed: boolean;
};

type PageRow = {
	practitionerId: number;
	slug: string;
	indexable: boolean;
	updatedAt: string;
	payload: PractitionerPayload;
	nextFreeAt: Date | null;
	bookingTimeZone: string | null;
};

/**
 * The practitioner page of a market's identifier (an RPPS in France, a regional
 * list key in Austria), from the `practitioner_pages` read model, or null when
 * there is none (unknown, removed, suppressed, or of another market). Cached
 * until the import revalidates `practitioner:{id}` (or `practitioner:*`).
 */
export async function getPractitionerPage(
	key: Pick<PractitionerKey, "country" | "idScheme" | "nationalId">,
): Promise<PractitionerPage | null> {
	"use cache";
	cacheTag(cacheTags.coarse.practitioner);
	const sql = getSql();
	const { country, idScheme, nationalId } = key;

	const [row] = await sql<PageRow[]>`
		SELECT pg.practitioner_id AS "practitionerId", pg.slug, pg.indexable, pg.payload,
			to_char(pg.content_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "updatedAt",
			p.next_free_at AS "nextFreeAt",
			(SELECT c.time_zone FROM care.calendars c
				WHERE c.practitioner_id = p.id AND c.status = 'open'
					-- An agenda a structure runs takes bookings only while structures do (runnable()).
					AND (${structuresEnabled()} OR NOT EXISTS (
						SELECT 1 FROM care.structure_agendas h WHERE h.calendar_id = c.id))
				ORDER BY c.created_at LIMIT 1) AS "bookingTimeZone"
		FROM directory.practitioners p
		JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
		WHERE p.country = ${country} AND p.id_scheme = ${idScheme} AND p.national_id = ${nationalId}
	`;
	if (!row) {
		// A page can appear with the next import; the import tags it by id, which
		// an unknown number does not have yet, so a miss is only kept for a day.
		// A known practitioner without a page (withheld, or removed by its owner, who
		// may restore it) is tagged by id: the import that brings the page back
		// expires the miss at once.
		const [known] = await sql<{ id: number }[]>`
			SELECT id FROM directory.practitioners
			WHERE country = ${country} AND id_scheme = ${idScheme} AND national_id = ${nationalId}
		`;
		if (known) cacheTag(cacheTags.practitioner(known.id));
		cacheLife("days");
		return null;
	}
	cacheLife("max");
	cacheTag(cacheTags.practitioner(row.practitionerId));

	const { payload } = row;
	const placeId = payload.primaryPlaceId;
	const places = placeId
		? await sql<PlaceRef[]>`
				SELECT c.id, c.kind, c.code, c.name, c.slug, c.department_code AS "departmentCode"
				FROM directory.places c WHERE c.id = ${placeId}
				UNION ALL
				SELECT d.id, d.kind, d.code, d.name, d.slug, d.department_code
				FROM directory.places c
				JOIN directory.places d ON d.country = c.country AND d.kind = 'department'
					AND d.code = c.department_code
				WHERE c.id = ${placeId}
			`
		: [];
	const commune = places.find((place) => place.kind !== "department") ?? null;
	const department = places.find((place) => place.kind === "department") ?? null;
	if (commune) cacheTag(cacheTags.place(commune.id));

	const listingSlug = payload.listingSlug;
	const listings = { country: false, department: false, commune: false };
	let neighbours: PractitionerLink[] = [];
	const countryKey = `${listingSlug}:${country.toLowerCase()}`;
	if (listingSlug) {
		const keys = [
			countryKey,
			department ? `${listingSlug}:${department.id}` : null,
			commune ? `${listingSlug}:${commune.id}` : null,
		].filter((key): key is string => key !== null);
		const existing = await sql<{ key: string }[]>`
			SELECT key FROM directory.landing_pages WHERE key = ANY (${keys}::text[])
		`;
		const found = new Set(existing.map((item) => item.key));
		listings.country = found.has(countryKey);
		listings.department = department ? found.has(`${listingSlug}:${department.id}`) : false;
		listings.commune = commune ? found.has(`${listingSlug}:${commune.id}`) : false;
		if (commune) cacheTag(cacheTags.listing(listingSlug, commune.id));

		if (placeId) {
			// Ring of the indexable practitioners of the same listing in the same
			// commune, ordered by md5(RPPS): the six after this one, wrapping around.
			neighbours = await sql<PractitionerLink[]>`
				WITH ring AS (
					SELECT p.id, p.slug, p.title_code, p.civility_code, p.first_name, p.last_name,
						p.listing_slug, md5(p.national_id) AS position
					FROM directory.practitioners p
					WHERE p.indexable AND p.listing_slug = ${listingSlug}
						AND p.primary_place_id = ${placeId} AND p.id <> ${row.practitionerId}
				)
				SELECT id, slug, title_code AS "titleCode", civility_code AS "civilityCode",
					first_name AS "firstName", last_name AS "lastName", listing_slug AS "listingSlug"
				FROM ring
				ORDER BY (position <= md5(${payload.nationalId})), position
				LIMIT 6
			`;
			for (const neighbour of neighbours) cacheTag(cacheTags.practitioner(neighbour.id));
		}
	}

	// The places the page does not show, summed up by region and listing.
	const others = siteViews(payload)
		.slice(PLACES_SHOWN)
		.map((view) => view.site.id);
	const byRegion = REGION_LISTING_MARKETS.has(country);
	const otherPlaces =
		others.length === 0
			? []
			: await sql<OtherPlaces[]>`
				WITH places AS (
					SELECT g.id, g.name, g.slug,
						coalesce(a.listing_slug, p.listing_slug) AS listing_slug, s.id AS site_id
					FROM directory.activities a
					JOIN directory.practitioners p ON p.id = a.practitioner_id
					JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
					JOIN directory.places pl ON pl.id = s.place_id
					JOIN directory.places g ON g.country = pl.country
						AND g.kind = ${byRegion ? "region" : "department"}
						AND g.code = ${byRegion ? sql`pl.region_code` : sql`pl.department_code`}
					WHERE a.practitioner_id = ${row.practitionerId} AND a.removed_at IS NULL
						AND NOT a.hidden AND s.id = ANY (${others}::integer[])
				)
				SELECT id AS "placeId", name AS "placeName", slug AS "placeSlug",
					listing_slug AS "listingSlug", count(DISTINCT site_id)::integer AS "siteCount",
					EXISTS (
						SELECT 1 FROM directory.landing_pages lp
						WHERE lp.key = places.listing_slug || ':' || places.id
					) AS listed
				FROM places
				GROUP BY id, name, slug, listing_slug
				ORDER BY count(DISTINCT site_id) DESC, name, listing_slug
			`;

	// Spain: the sources of its sites' points, which its page credits.
	const siteIds = payload.activities.flatMap((activity) =>
		activity.site ? [activity.site.id] : [],
	);
	const pointSources =
		country === "ES" && siteIds.length > 0
			? (
					await sql<{ source: string }[]>`
						SELECT DISTINCT geo_source AS source FROM directory.sites
						WHERE id = ANY (${siteIds}::integer[]) AND geo_source IS NOT NULL
							AND geo_source <> 'centroid'
						ORDER BY 1
					`
				).map((point) => point.source)
			: [];

	return {
		practitionerId: row.practitionerId,
		slug: row.slug,
		indexable: row.indexable,
		updatedAt: row.updatedAt,
		payload,
		pointSources,
		commune,
		department,
		listings,
		neighbours,
		otherPlaces,
		booking: {
			open:
				bookingEnabled() &&
				countryAdapter(country).features.booking &&
				row.bookingTimeZone !== null,
			nextFreeAt: row.nextFreeAt ? new Date(row.nextFreeAt).toISOString() : null,
			timeZone: row.bookingTimeZone,
		},
	};
}

/**
 * The slug of the page a removed page was merged into (`practitioners.merged_into_id`, migration
 * 0045: a Walloon care home's site at the home's own address, which had a page of its own), for
 * its URL's permanent redirect; null when the page was not merged, or its target has no page.
 * Tagged by both practitioners: either one's next import change expires it.
 */
export async function getMergedPractitionerSlug(
	key: Pick<PractitionerKey, "country" | "idScheme" | "nationalId">,
): Promise<string | null> {
	"use cache";
	cacheTag(cacheTags.coarse.practitioner);
	const { country, idScheme, nationalId } = key;
	const [row] = await getSql()<{ id: number; targetId: number | null; slug: string | null }[]>`
		SELECT p.id, t.id AS "targetId", pg.slug
		FROM directory.practitioners p
		LEFT JOIN directory.practitioners t ON t.id = p.merged_into_id AND t.status = 'active'
		LEFT JOIN directory.practitioner_pages pg ON pg.practitioner_id = t.id
		WHERE p.country = ${country} AND p.id_scheme = ${idScheme} AND p.national_id = ${nationalId}
			AND p.status = 'removed'
	`;
	if (row) cacheTag(cacheTags.practitioner(row.id));
	if (row?.targetId) cacheTag(cacheTags.practitioner(row.targetId));
	if (row?.slug) cacheLife("max");
	else cacheLife("days");
	return row?.slug ?? null;
}

/**
 * A few practitioner slugs prerendered at build time (`generateStaticParams`
 * needs at least one with `ensureStatic`). Every other page is rendered on its
 * first request and cached.
 */
export async function samplePractitionerSlugs(limit: number, country = "FR"): Promise<string[]> {
	const rows = await getSql()<{ slug: string }[]>`
		SELECT slug FROM directory.practitioner_pages
		WHERE indexable AND country = ${country}
		ORDER BY practitioner_id
		LIMIT ${limit}
	`;
	return rows.map((row) => row.slug);
}

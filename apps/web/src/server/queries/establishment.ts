import "server-only";

import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { cacheLife, cacheTag } from "next/cache";
import type { Accessibility } from "~/lib/owner-content";
import { OWNER_SHOWS_PHONE } from "~/lib/owner-phone";
import { label } from "~/lib/practitioner-view";
import { bookingEnabled } from "../booking/config";
import { cacheTags } from "../cache-tags";
import { getSql } from "../db";
import { structuresEnabled } from "../structures/config";
import type { PlaceRef, PractitionerLink } from "./types";

/**
 * The establishment's own page of FINESS+ (#323): one of the kinds a patient visits or contacts
 * (a pharmacy, an EHPAD, a laboratory…), published whether or not a practitioner works there.
 */
export type EstablishmentOwn = {
	/** Its page's row (`practitioners`, scheme `FR-FINESS`). */
	id: number;
	/** The kind's listing (`pharmacie`, `ehpad`…). */
	listingSlug: string;
	professionCode: string;
	indexable: boolean;
	/** Its own place (`sites`, source `finess`), whose tag its changes send. */
	siteId: number;
	/**
	 * Ameli's list of health centres (#323): the listings of the specialties the centre offers,
	 * when it matches (same FINESS number and postcode); empty otherwise.
	 */
	specialties: string[];
};

/** A practitioner who agreed to be shown by the structure, or whose agenda it runs. */
export type StructureProfessional = PractitionerLink & {
	/** They take online bookings: the link to their own page opens there. */
	bookable: boolean;
	/** The structure runs their agenda here and it takes bookings: that agenda, not another place. */
	here: { calendarId: string; nextFreeAt: string | null; timeZone: string } | null;
};

/** What the structure that manages the page states (FEATURE_STRUCTURES). */
export type StructureStatements = {
	bio: string | null;
	languages: string[];
	accessibility: Accessibility | null;
	website: string | null;
	/** Date (YYYY-MM-DD, Europe/Paris) of its last statement: content or opening hours. */
	statedOn: string;
	professionals: StructureProfessional[];
};

export type EstablishmentPage = {
	siteId: number;
	slug: string;
	name: string;
	kind: string;
	finessEt: string;
	addressLine: string | null;
	addressComplement: string | null;
	postcode: string | null;
	placeName: string | null;
	latitude: number | null;
	longitude: number | null;
	geoPrecision: string | null;
	/**
	 * Its number; its own page's (FINESS+, Ameli's) only while that page's owner shows its phone
	 * (`OWNER_SHOWS_PHONE`), and first the one that owner states.
	 */
	phone: string | null;
	/**
	 * Where the phone comes from: the structure itself, the registry's site or FINESS+
	 * (`registry`), or Ameli's list.
	 */
	phoneSource: "structure" | "registry" | "ameli" | null;
	commune: PlaceRef | null;
	department: PlaceRef | null;
	/** The establishment's own page of FINESS+, when it is one of the kinds listed. */
	establishment: EstablishmentOwn | null;
	/** What the structure that manages the page states; null while nobody does. */
	structure: StructureStatements | null;
	/** Practitioners with a public page and a patient-facing activity here, alphabetical. */
	practitioners: (PractitionerLink & { indexable: boolean })[];
	updatedAt: string;
};

export type EstablishmentLookup =
	| { kind: "found"; page: EstablishmentPage }
	| { kind: "moved"; slug: string }
	| { kind: "not_found" };

type SiteRow = {
	siteId: number;
	slug: string | null;
	name: string;
	kind: string;
	finessEt: string;
	addressLine: string | null;
	addressComplement: string | null;
	postcode: string | null;
	placeName: string | null;
	placeId: number | null;
	latitude: number | null;
	longitude: number | null;
	geoPrecision: string | null;
	phone: string | null;
	updatedAt: string;
};

/** A site's facts as the page prints them (`s` its alias, `pl` its place's). */
const SITE_COLUMNS = `
	s.id AS "siteId", s.slug, coalesce(s.finess_name, s.name, s.slug) AS name, s.kind,
	s.finess_et AS "finessEt", coalesce(s.geo_address_line, s.address_line) AS "addressLine",
	s.address_complement AS "addressComplement", s.postcode,
	directory.address_town(s.country_code, s.commune_label, pl.name) AS "placeName",
	s.place_id AS "placeId",
	round(ST_Y(s.location::geometry)::numeric, 6)::float8 AS latitude,
	round(ST_X(s.location::geometry)::numeric, 6)::float8 AS longitude,
	s.geo_precision AS "geoPrecision", s.phone,
	to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "updatedAt"
`;

/**
 * An establishment page by its slug, or by its trailing FINESS number when the name part is
 * outdated (308). The page is an establishment of FINESS+ of a kind listed (#323), with the
 * practitioners who work there if any, or a registry site with at least one practitioner page:
 * anything else has nothing to show (404).
 *
 * A page that existed before #323 keeps its URL: the registry's site of the number holds the
 * slug, and the establishment's own page (`practitioners`, scheme `FR-FINESS`) has the same one.
 * The facts are the registry site's when it has the slug (as before), else the establishment's
 * own place's.
 */
export async function getEstablishment(slug: string, finess: string): Promise<EstablishmentLookup> {
	"use cache";
	// Practitioners joining or leaving are not tagged on the site: refreshed weekly.
	cacheLife("weeks");
	cacheTag(cacheTags.coarse.site);
	const sql = getSql();

	type OwnRow = EstablishmentOwn & {
		slug: string;
		ameliPhone: string | null;
		/** Its owner has not hidden its phone (`OWNER_SHOWS_PHONE`). */
		showsPhone: boolean;
		status: string;
	};
	const [own] = await sql<OwnRow[]>`
		SELECT p.id, p.slug, p.listing_slug AS "listingSlug", p.profession_code AS "professionCode",
			p.indexable, p.status, s.id AS "siteId", a.ameli_phone AS "ameliPhone",
			${sql.unsafe(OWNER_SHOWS_PHONE("p.id"))} AS "showsPhone",
			coalesce(s.ameli_specialties, '{}') AS specialties
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
		WHERE p.country = 'FR' AND p.id_scheme = ${FR_FINESS_SCHEME} AND p.status = 'active'
			AND p.withheld_at IS NULL AND (p.slug = ${slug} OR p.national_id = ${finess})
		ORDER BY (p.slug = ${slug}) DESC, p.id
		LIMIT 1
	`;
	// The registry's site that holds the page's slug, as before #323.
	const [held] = await sql<SiteRow[]>`
		SELECT ${sql.unsafe(SITE_COLUMNS)}
		FROM directory.sites s
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		WHERE s.removed_at IS NULL AND s.slug IS NOT NULL
			AND (s.slug = ${own?.slug ?? slug} OR s.finess_et = ${finess})
		ORDER BY (s.slug = ${own?.slug ?? slug}) DESC, s.id
		LIMIT 1
	`;
	const canonical = own?.slug ?? held?.slug ?? null;
	if (!canonical) return { kind: "not_found" };
	// Its own tag too: what its owner states, and who they say works there.
	if (own) cacheTag(cacheTags.site(own.siteId), cacheTags.practitioner(own.id));
	if (held) cacheTag(cacheTags.site(held.siteId));
	if (canonical !== slug) return { kind: "moved", slug: canonical };

	const [site] =
		held && held.slug === canonical
			? [held]
			: own
				? await sql<SiteRow[]>`
						SELECT ${sql.unsafe(SITE_COLUMNS)}
						FROM directory.sites s
						LEFT JOIN directory.places pl ON pl.id = s.place_id
						WHERE s.id = ${own.siteId}
					`
				: [];
	if (!site) return { kind: "not_found" };

	// The practitioners of every live place of the number (the registry may file several
	// structures under one), the establishment's own page aside.
	type Listed = PractitionerLink & { indexable: boolean };
	const rows = await sql<(Listed & { sort_last: string; sort_first: string })[]>`
		SELECT DISTINCT p.id, p.slug, p.title_code AS "titleCode", p.civility_code AS "civilityCode",
			p.first_name AS "firstName", p.last_name AS "lastName", p.listing_slug AS "listingSlug",
			p.indexable, directory.text_norm(p.last_name) AS sort_last,
			directory.text_norm(p.first_name) AS sort_first
		FROM directory.sites s
		JOIN directory.activities a ON a.site_id = s.id AND a.removed_at IS NULL AND NOT a.hidden
			AND a.practice_kind IN ('office', 'health_center', 'hospital')
		JOIN directory.practitioners p ON p.id = a.practitioner_id AND p.status = 'active'
			AND p.id_scheme <> ${FR_FINESS_SCHEME}
		JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
		WHERE s.removed_at IS NULL
			AND (s.id = ${site.siteId} OR (s.finess_et = ${site.finessEt} AND s.slug IS NULL))
		ORDER BY sort_last, sort_first, p.id
	`;
	if (rows.length === 0 && !own) return { kind: "not_found" };
	const practitioners: Listed[] = rows.map(
		({ sort_last: _last, sort_first: _first, ...item }) => item,
	);

	const places = site.placeId
		? await sql<PlaceRef[]>`
				SELECT c.id, c.kind, c.code, c.name, c.slug, c.department_code AS "departmentCode"
				FROM directory.places c WHERE c.id = ${site.placeId}
				UNION ALL
				SELECT d.id, d.kind, d.code, d.name, d.slug, d.department_code
				FROM directory.places c
				JOIN directory.places d ON d.country = c.country AND d.kind = 'department'
					AND d.code = c.department_code
				WHERE c.id = ${site.placeId}
			`
		: [];
	// The establishment's own number, else the registry site's, else Ameli's (#290, #323). The
	// numbers of its own page (its place's, Ameli's) only while that page's owner shows its phone,
	// as the page itself would; a registry site's of the number is the establishment's own.
	const ownPhones = own?.showsPhone ?? false;
	const [ownSite] =
		own && ownPhones && own.siteId !== site.siteId
			? await sql<{ phone: string | null }[]>`
					SELECT phone FROM directory.sites WHERE id = ${own.siteId}
				`
			: [];
	const sitePhone = own && !ownPhones && own.siteId === site.siteId ? null : site.phone;
	const registryPhone = sitePhone ?? ownSite?.phone ?? null;
	const stated = own ? await structureStatements(own.id) : null;
	const statedPhone = ownPhones ? (stated?.phone ?? null) : null;
	const phone = statedPhone ?? registryPhone ?? (ownPhones ? own?.ameliPhone : null) ?? null;
	const { placeId: _placeId, slug: _slug, ...rest } = site;
	return {
		kind: "found",
		page: {
			...rest,
			slug: canonical,
			name: label(rest.name) ?? rest.name,
			addressLine: label(rest.addressLine),
			addressComplement: label(rest.addressComplement),
			phone,
			phoneSource: statedPhone ? "structure" : registryPhone ? "registry" : phone ? "ameli" : null,
			commune: places.find((place) => place.kind !== "department") ?? null,
			department: places.find((place) => place.kind === "department") ?? null,
			establishment: own
				? {
						id: own.id,
						listingSlug: own.listingSlug,
						professionCode: own.professionCode,
						indexable: own.indexable,
						siteId: own.siteId,
						specialties: own.specialties,
					}
				: null,
			structure: stated?.statements ?? null,
			practitioners,
		},
	};
}

/**
 * What the structure that manages an establishment's page states, with its professionals: those
 * who accepted, or whose agenda it runs and opened (`care.structure_agendas`), while their own page
 * is claimed and open to visitors. Tagged with each of them, so that one who leaves the directory
 * leaves this page at once. Null while nobody manages the page.
 */
async function structureStatements(
	id: number,
): Promise<{ phone: string | null; statements: StructureStatements } | null> {
	if (!structuresEnabled()) return null;
	const sql = getSql();
	const [row] = await sql<
		(Omit<StructureStatements, "professionals"> & { phone: string | null })[]
	>`
		SELECT pr.bio, pr.languages, pr.accessibility, pr.website, pr.phone,
			to_char(greatest(pr.updated_at, (
				SELECT max(h.updated_at) FROM directory.practitioner_opening_hours h
				WHERE h.practitioner_id = p.id
			)) AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') AS "statedOn"
		FROM directory.practitioners p
		JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
		WHERE p.id = ${id} AND p.claim_status = 'claimed' AND p.owner_org_id IS NOT NULL
			AND pr.published_at IS NOT NULL
	`;
	if (!row) return null;
	const linked = await sql<
		(Omit<StructureProfessional, "here"> & {
			shown: boolean;
			calendarId: string | null;
			nextFreeAt: Date | string | null;
			timeZone: string | null;
		})[]
	>`
		SELECT p.id, p.slug, p.title_code AS "titleCode", p.civility_code AS "civilityCode",
			p.first_name AS "firstName", p.last_name AS "lastName", p.listing_slug AS "listingSlug",
			${bookingEnabled()} AND EXISTS (
				SELECT 1 FROM care.calendars c WHERE c.practitioner_id = p.id AND c.status = 'open'
			) AS bookable,
			p.status = 'active' AND p.claim_status = 'claimed' AND p.withheld_at IS NULL AND EXISTS (
				SELECT 1 FROM directory.practitioner_pages pg WHERE pg.practitioner_id = p.id
			) AND (l.id IS NOT NULL OR c.id IS NOT NULL) AS shown,
			c.id AS "calendarId", h.next_free_at AS "nextFreeAt", c.time_zone AS "timeZone"
		FROM directory.practitioners p
		LEFT JOIN directory.structure_professionals l
			ON l.practitioner_id = p.id AND l.structure_id = ${id} AND l.status = 'accepted'
		LEFT JOIN care.structure_agendas h
			ON h.practitioner_id = p.id AND h.structure_id = ${id} AND h.status = 'accepted'
		LEFT JOIN care.calendars c
			ON c.id = h.calendar_id AND c.status = 'open' AND ${bookingEnabled()}
		WHERE p.id IN (
			SELECT practitioner_id FROM directory.structure_professionals
			WHERE structure_id = ${id} AND status = 'accepted'
			UNION
			SELECT practitioner_id FROM care.structure_agendas
			WHERE structure_id = ${id} AND status = 'accepted'
		)
		ORDER BY directory.text_norm(p.last_name), directory.text_norm(p.first_name), p.id
	`;
	if (linked.length > 0) cacheTag(...linked.map((item) => cacheTags.practitioner(item.id)));
	const { phone, ...facts } = row;
	return {
		phone,
		statements: {
			...facts,
			professionals: linked
				.filter((item) => item.shown)
				.map(({ shown: _shown, calendarId, nextFreeAt, timeZone, ...professional }) => ({
					...professional,
					here:
						calendarId && timeZone
							? {
									calendarId,
									nextFreeAt: nextFreeAt ? new Date(nextFreeAt).toISOString() : null,
									timeZone,
								}
							: null,
				})),
		},
	};
}

/** A structure as a practitioner's page names it. */
export type StructureLink = { id: number; slug: string; name: string };

/** The structures a practitioner agreed to be shown by, while they manage their page. */
export async function getStructuresOf(practitionerId: number): Promise<StructureLink[]> {
	"use cache";
	cacheLife("max");
	cacheTag(cacheTags.coarse.practitioner, cacheTags.practitioner(practitionerId));
	if (!structuresEnabled()) return [];
	const rows = await getSql()<(StructureLink & { shown: boolean })[]>`
		SELECT p.id, p.slug, p.last_name AS name,
			p.status = 'active' AND p.claim_status = 'claimed' AND p.withheld_at IS NULL AS shown
		FROM directory.structure_professionals l
		JOIN directory.practitioners p ON p.id = l.structure_id
		WHERE l.practitioner_id = ${practitionerId} AND l.status = 'accepted'
		ORDER BY p.last_name, p.id
	`;
	if (rows.length > 0) cacheTag(...rows.map((row) => cacheTags.practitioner(row.id)));
	return rows.flatMap(({ shown, ...row }) =>
		shown ? [{ ...row, name: label(row.name) ?? row.name }] : [],
	);
}

/** Establishment slugs prerendered at build time: the largest hospitals, else establishments. */
export async function sampleEstablishmentSlugs(limit: number): Promise<string[]> {
	const rows = await getSql()<{ slug: string }[]>`
		SELECT s.slug FROM directory.sites s
		JOIN directory.activities a ON a.site_id = s.id AND a.removed_at IS NULL
			AND a.practice_kind IN ('hospital', 'health_center')
		JOIN directory.practitioners p ON p.id = a.practitioner_id AND p.indexable
		WHERE s.slug IS NOT NULL AND s.removed_at IS NULL
		GROUP BY s.slug
		ORDER BY count(DISTINCT p.id) DESC, s.slug
		LIMIT ${limit}
	`;
	return rows.map((row) => row.slug);
}

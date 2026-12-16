import "server-only";
import { withoutTrunkZero } from "@apercura/core";
import { type ApiRegisterKind, apiRegisters, paidReuseAllowed } from "@apercura/core/api";
import { COUNTRY_ADAPTERS } from "@apercura/core/country";
import type { Sql } from "@apercura/db";
import { MARKET_LOCALES, type MarketCountry } from "~/i18n/locales";
import { genderOf, getTaxonomyLabels, type TaxonomyLabels } from "~/lib/labels";
import { pageHrefOf } from "~/lib/page-href";
import { professionKindSlugOf } from "~/lib/practitioner-page-facts";
import { absoluteUrl } from "~/lib/site-url";
import type { ActivityPayload, PractitionerPayload } from "../queries/types";
import { creditsOf } from "./credits";
import { decodeCursor, encodeCursor } from "./cursor";
import { ApiProblem } from "./problem";
import type { ApiEstablishment, ApiLocation, ApiPractitioner, DirectoryQuery } from "./schemas";

/*
 * Practitioners and establishments, from the read model the website's pages are built from
 * (`directory.practitioner_pages`). Two things differ from the pages:
 *
 * - only what the registers publish is served. What a practitioner wrote on their own page (text,
 *   photo, fees, languages, places they added) is theirs, given to Apercura for that page, and is
 *   under no open licence;
 * - the lists are read by key, never by offset, so a customer can read a whole department without
 *   a page getting slower or a row being read twice. The website's own search ranks and pages by
 *   offset, hence the one query of this file.
 *
 * Nothing here is cached: a page withheld or removed is gone from the next answer.
 */

type Row = {
	id: number;
	slug: string;
	idScheme: string;
	payload: PractitionerPayload;
	updatedAt: Date;
	distance: number | null;
};

/** A published page of one of the registers served: never a withheld, left or unindexed one. */
const served = (sql: Sql, country: string, schemes: readonly string[]) => sql`
	pg.country = ${country} AND pg.indexable AND p.id_scheme = ANY (${[...schemes]}::text[])
	AND p.status = 'active' AND p.withheld_at IS NULL
	-- A suppressed page is gone already; its number is checked too, should an import bring it back.
	AND NOT EXISTS (
		SELECT 1 FROM directory.suppressions gone
		WHERE gone.country = p.country AND gone.id_scheme = p.id_scheme
			AND gone.national_id = p.national_id
	)`;

const columns = (sql: Sql) => sql`
	p.id, pg.slug, p.id_scheme AS "idScheme", pg.payload, pg.content_updated_at AS "updatedAt"`;

/** A place of practice a register gives, the only ones a filter looks at. */
const registerSite = (sql: Sql) => sql`
	a.removed_at IS NULL AND NOT a.hidden AND a.source <> 'owner' AND s.removed_at IS NULL
	AND a.practice_kind IN ('office', 'health_center', 'hospital')`;

/** A place to filter by, with the areas a search document names it by (`place_ids`). */
type Target = { id: number; kind: string; code: string; areas: number[] };

async function targetOf(sql: Sql, country: string, id: number): Promise<Target> {
	// The documents name a person's towns and departments, never their region.
	const [target] = await sql<Target[]>`
		SELECT t.id, t.kind, t.code, CASE WHEN t.kind = 'region' THEN ARRAY(
			SELECT d.id FROM directory.places d
			WHERE d.country = t.country AND d.kind = 'department' AND d.region_code = t.code
				AND d.removed_at IS NULL
		) ELSE ARRAY[t.id] END AS areas
		FROM directory.places t
		WHERE t.id = ${id} AND t.country = ${country} AND t.removed_at IS NULL
	`;
	if (!target) {
		throw new ApiProblem(
			404,
			"PLACE_NOT_FOUND",
			`No place ${id} in ${country}: see /api/v1/places.`,
		);
	}
	return target;
}

/**
 * The pages with a place of practice in the target: itself, its city, its area. Not async: a
 * fragment is a thenable, which an `await` would send as a query.
 */
const inPlace = (sql: Sql, country: string, { id, kind, code, areas }: Target) => {
	const area =
		kind === "department"
			? sql`OR (pl.country = ${country} AND pl.department_code = ${code})`
			: kind === "region"
				? sql`OR (pl.country = ${country} AND pl.region_code = ${code})`
				: sql``;
	// The documents narrow it down by index; the places of practice then say it is a register's.
	// OFFSET 0 keeps that second check row by row: as a join, it was made for every person of a
	// region before the first fifty were kept (three seconds on a large one, against ten ms).
	return sql`AND p.id IN (
		SELECT sd.practitioner_id FROM directory.search_docs sd
		WHERE sd.country = ${country} AND sd.place_ids && ${areas}::integer[]
	) AND EXISTS (
		SELECT 1 FROM directory.activities a
		JOIN directory.sites s ON s.id = a.site_id
		JOIN directory.places pl ON pl.id = s.place_id
		WHERE a.practitioner_id = p.id AND ${registerSite(sql)}
			AND (pl.id = ${id} OR pl.parent_id = ${id} ${area})
		OFFSET 0
	)`;
};

/**
 * The circles to look in, in metres, up to the one asked: in a large city the first page is within
 * a few hundred metres, and measuring a hundred thousand addresses to find it took seconds. Each
 * starts from the last distance read. The half metre takes in whoever rounds to the circle's edge.
 */
function circles(radius: number, from: number): number[] {
	const steps = [1_000, 4_000, 16_000].map((step) => from + step + 0.5);
	return [...steps.filter((step) => step < radius), radius];
}

async function readPage(
	sql: Sql,
	schemes: readonly string[],
	query: DirectoryQuery,
): Promise<{ rows: Row[]; next: string | null }> {
	const { country, lat, lon, radius_km: radius, limit } = query;
	const around = lat !== undefined && lon !== undefined && radius !== undefined;
	const cursor = decodeCursor(query.cursor, around ? 2 : 1);
	const target = query.place === undefined ? null : await targetOf(sql, country, query.place);
	const filters = sql`${served(sql, country, schemes)}
		${query.profession ? sql`AND p.listing_slug = ${query.profession}` : sql``}
		${target ? inPlace(sql, country, target) : sql``}`;

	const byId = () => sql<Row[]>`
		SELECT ${columns(sql)}, NULL::integer AS distance
		FROM directory.practitioners p
		JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
		WHERE ${filters} ${cursor ? sql`AND pg.practitioner_id > ${cursor[0]}::integer` : sql``}
		ORDER BY pg.practitioner_id
		LIMIT ${limit + 1}
	`;
	const within = (metres: number, longitude: number, latitude: number) => {
		const point = sql`ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography`;
		// Whole metres: the distance is a sort key too, and must read back exactly from the cursor.
		const distance = sql`round(min(ST_Distance(s.location, ${point})))::integer`;
		return sql<Row[]>`
			SELECT ${columns(sql)}, near.distance
			FROM (
				SELECT a.practitioner_id, ${distance} AS distance
				FROM directory.sites s
				JOIN directory.activities a ON a.site_id = s.id
				WHERE ${registerSite(sql)} AND ST_DWithin(s.location, ${point}, ${metres})
				GROUP BY a.practitioner_id
				${cursor?.length === 2 ? sql`HAVING (${distance}, a.practitioner_id) > (${cursor[0]}::integer, ${cursor[1]}::integer)` : sql``}
			) near
			JOIN directory.practitioners p ON p.id = near.practitioner_id
			JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
			WHERE ${filters}
			ORDER BY near.distance, pg.practitioner_id
			LIMIT ${limit + 1}
		`;
	};

	let rows: Row[] = [];
	if (around) {
		for (const metres of circles(radius * 1000, cursor?.[0] ?? 0)) {
			rows = await within(metres, lon, lat);
			if (rows.length > limit) break;
		}
	} else {
		rows = await byId();
	}
	const page = rows.slice(0, limit);
	const last = page.at(-1);
	return {
		rows: page,
		next:
			rows.length > limit && last
				? encodeCursor(last.distance === null ? [last.id] : [last.distance, last.id])
				: null,
	};
}

/** One page, by the number its register gives it or by its slug. */
async function readOne(
	sql: Sql,
	country: string,
	schemes: readonly string[],
	key: string,
): Promise<Row> {
	const [row] = await sql<Row[]>`
		SELECT ${columns(sql)}, NULL::integer AS distance
		FROM directory.practitioners p
		JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
		WHERE ${served(sql, country, schemes)} AND p.id IN (
			-- One index each: the register's number, then the slug.
			SELECT id FROM directory.practitioners
			WHERE country = ${country} AND id_scheme = ANY (${[...schemes]}::text[])
				AND national_id = ${key}
			UNION ALL
			SELECT id FROM directory.practitioners WHERE slug = ${key}
		)
		ORDER BY (p.national_id = ${key}) DESC, p.id
		LIMIT 1
	`;
	if (!row) {
		throw new ApiProblem(404, "NOT_FOUND", "No page of this register bears this number or slug.");
	}
	return row;
}

/** Whether a place of practice comes from a register served, never from the page's owner. */
function fromServedSource(country: string, activity: ActivityPayload): boolean {
	const { source } = activity;
	if (source === "owner") return false;
	const registry = COUNTRY_ADAPTERS[country as MarketCountry]?.registries.find(
		(item) => item.id === source,
	);
	// France's activities say `ans` or `finess`, which its registers' sources already answer for.
	return !registry || paidReuseAllowed(country, registry.id);
}

function locationsOf(payload: PractitionerPayload): ApiLocation[] {
	// An owner who hides the phone on their page hides it here too.
	const showPhone = payload.profile?.showPhone !== false;
	return payload.activities.flatMap((activity): ApiLocation[] => {
		const { site } = activity;
		if (!site || !fromServedSource(payload.country, activity)) return [];
		return [
			{
				name: site.name ?? site.establishmentName,
				kind: activity.practiceKind,
				address_line: site.addressLine,
				address_complement: site.addressComplement,
				postcode: site.postcode,
				town: site.locality ?? site.placeName,
				place_id: site.placeId,
				department_code: site.departmentCode,
				latitude: site.latitude,
				longitude: site.longitude,
				coordinates_precision: site.geoPrecision,
				phone: showPhone && site.phone ? withoutTrunkZero(site.phone) : null,
				phone_kind: showPhone && site.phone ? site.phoneKind : null,
				finess: site.finessEt,
				primary: activity.isPrimary,
			},
		];
	});
}

function common(row: Row, labels: TaxonomyLabels) {
	const { payload } = row;
	const country = payload.country as MarketCountry;
	const gender = genderOf(payload.civilityCode);
	const profession = labels.profession(professionKindSlugOf(payload.professionCode), gender);
	const listing = labels.occupation(payload.listingSlug, gender, payload.professionCode);
	return {
		shared: {
			id: payload.nationalId,
			register: row.idScheme,
			country,
			slug: row.slug,
			url: absoluteUrl(
				pageHrefOf({ slug: row.slug, listingSlug: payload.listingSlug }),
				MARKET_LOCALES[country],
			),
			name: labels.personName(payload),
			profession: { code: payload.professionCode, label: profession ?? listing },
			listing: payload.listingSlug,
			locations: locationsOf(payload),
			distance_m: row.distance,
			updated_at: new Date(row.updatedAt).toISOString(),
		},
		listing,
	};
}

function practitionerOf(row: Row, labels: TaxonomyLabels): ApiPractitioner {
	const { payload } = row;
	const { shared, listing } = common(row, labels);
	return {
		...shared,
		civility_code: payload.civilityCode,
		title_code: payload.titleCode,
		first_name: payload.firstName,
		last_name: payload.lastName,
		specialty_code: payload.primarySpecialtyCode,
		specialty: listing === shared.profession.label ? null : listing,
		billing: payload.ameli
			? {
					sector: payload.ameli.billingSector,
					optam: payload.ameli.optam,
					carte_vitale: payload.ameli.carteVitale,
				}
			: null,
	};
}

function establishmentOf(row: Row, labels: TaxonomyLabels): ApiEstablishment {
	const { shared, listing } = common(row, labels);
	return { ...shared, category: listing };
}

function registersOf(country: string, kind: ApiRegisterKind) {
	const registers = apiRegisters(country, kind);
	return { registers, schemes: Object.keys(registers) };
}

/** The sources of the registers `rows` come from; of every register served when there are none. */
function sourcesOf(registers: ReturnType<typeof apiRegisters>, rows: readonly Row[]): string[] {
	const shown = new Set(rows.map((row) => row.idScheme));
	const schemes = Object.keys(registers);
	return (shown.size > 0 ? schemes.filter((scheme) => shown.has(scheme)) : schemes).flatMap(
		(scheme) => registers[scheme]?.sources ?? [],
	);
}

/** How one part of the directory writes its items. */
type Mapper<T> = (row: Row, labels: TaxonomyLabels) => T;

/** A page of a part of the directory, with its credits. */
async function list<T>(sql: Sql, kind: ApiRegisterKind, query: DirectoryQuery, map: Mapper<T>) {
	const { registers, schemes } = registersOf(query.country, kind);
	const { rows, next } = await readPage(sql, schemes, query);
	const labels = await getTaxonomyLabels(MARKET_LOCALES[query.country as MarketCountry]);
	return {
		data: rows.map((row) => map(row, labels)),
		next_cursor: next,
		...(await creditsOf(query.country, sourcesOf(registers, rows))),
	};
}

/** One item of a part of the directory, with its credits. */
async function read<T>(
	sql: Sql,
	kind: ApiRegisterKind,
	country: string,
	key: string,
	map: Mapper<T>,
) {
	const { registers, schemes } = registersOf(country, kind);
	const row = await readOne(sql, country, schemes, key);
	const labels = await getTaxonomyLabels(MARKET_LOCALES[country as MarketCountry]);
	return {
		data: map(row, labels),
		...(await creditsOf(country, sourcesOf(registers, [row]))),
	};
}

export const listPractitioners = (sql: Sql, query: DirectoryQuery) =>
	list(sql, "practitioner", query, practitionerOf);
export const listEstablishments = (sql: Sql, query: DirectoryQuery) =>
	list(sql, "establishment", query, establishmentOf);
export const readPractitioner = (sql: Sql, country: string, key: string) =>
	read(sql, "practitioner", country, key, practitionerOf);
export const readEstablishment = (sql: Sql, country: string, key: string) =>
	read(sql, "establishment", country, key, establishmentOf);

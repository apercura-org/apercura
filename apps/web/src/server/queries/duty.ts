import "server-only";

import { countryAdapter, type RegistrySource } from "@apercura/core/country";
import {
	DUTY_BOARD_DAYS,
	type DutyKind,
	dutyBoardWindow,
	dutyMarketOf,
	isDutyKind,
} from "@apercura/core/duty";
import { type LocalDate, localToInstant, parseLocalDate } from "@apercura/core/time";
import type { Sql } from "@apercura/db";
import { cacheLife, cacheTag } from "next/cache";
import { type DutyHours, dutyContact, dutyHours } from "~/lib/duty-view";
import { OWNER_SHOWS_PHONE } from "~/lib/owner-phone";
import { cacheTags } from "../cache-tags";
import { getSql, hasDatabaseUrl } from "../db";
import { dutyClockNow } from "../duty-clock";
import type { PlaceRef } from "./types";

/*
 * The pharmacies on duty (`directory.pharmacy_duty`, refreshed every hour by `etl:duty`), as the
 * pages read them: the slots of a market, a department (a district) or a commune, from the day
 * before to the last day a page shows, each with the pharmacy's page when the rota names one.
 *
 * Cached for five minutes at most and tagged `duty:<cc>` (a market) or `duty:<cc>:<place id>` (a
 * place: the refresh queues the tag of each place whose slots changed, and of its department), all
 * expired at once (`revalidationProfile`). What is on duty now is never cached: the pages compute
 * it for each request from these slots (`dutyBoard`), which stay right until the rota changes.
 */

/**
 * Five minutes, fifteen at most: stale and revalidated after five minutes, so a page reading it
 * keeps a static shell (a pharmacy's page: Next.js leaves a cache of five minutes or more in the
 * shell), and expired after fifteen. Shorter than the hourly refresh, which expires the tags of
 * what it changed anyway; this bounds what a missed revalidation would leave (docs/public-site.md,
 * "Known limit").
 */
export const DUTY_CACHE_LIFE = { stale: 300, revalidate: 300, expire: 900 } as const;

/** The pharmacy's page, when the rota names one that is published. */
export type DutyPage = {
	slug: string;
	titleCode: string | null;
	civilityCode: string | null;
	firstName: string;
	lastName: string;
};

/** One slot of a pharmacy on duty, as a page prints it. */
export type DutyEntry = {
	id: number;
	/** UTC ms, the start included. */
	startsAt: number;
	/** UTC ms, the end excluded. */
	endsAt: number;
	kind: DutyKind;
	source: string;
	/** The rota's key of the pharmacy (its registration number in Cyprus). */
	sourceKey: string;
	/** The rota's own name of the pharmacy (built from its address, never a person's). */
	name: string;
	/**
	 * The address: the rota's (its street, then its postcode and town), the freshest and the one
	 * the pharmacy on duty is at (a page, from an older edition of a register, can still hold the
	 * address a pharmacy left); the page's street only when the rota gives none.
	 */
	address: string | null;
	/** Whether `address` is the rota's, which names its town (a page's street does not). */
	addressFromRota: boolean;
	/**
	 * E.164: the rota's public number, else the page's when the rota gives none (Florence's) and
	 * the page's owner has not hidden it (`OWNER_SHOWS_PHONE`). The rota's own number is its
	 * publisher's, shown whatever the page's owner chose.
	 */
	phone: string | null;
	/** The municipality or community the slot is in, and its department. */
	place: PlaceRef;
	department: PlaceRef | null;
	page: DutyPage | null;
};

export type DutyEntries = {
	entries: DutyEntry[];
	/** When the rota was last read (ISO instant): the latest refresh of the slots read. */
	fetchedAt: string | null;
};

/** What a page of on-duty pharmacies covers: a market, a department or a commune. */
export type DutyScope =
	| { kind: "market" }
	| { kind: "department"; place: Pick<PlaceRef, "id" | "code"> }
	| { kind: "commune"; place: Pick<PlaceRef, "id"> };

type Row = {
	id: number;
	startsAt: Date;
	endsAt: Date;
	kind: string;
	source: string;
	sourceKey: string;
	name: string;
	rotaAddress: string | null;
	rotaPhone: string | null;
	fetchedAt: Date;
	placeId: number;
	placeKind: PlaceRef["kind"];
	placeCode: string;
	placeName: string;
	placeSlug: string;
	placeDepartmentCode: string | null;
	departmentId: number | null;
	departmentCode: string | null;
	departmentName: string | null;
	departmentSlug: string | null;
	pageSlug: string | null;
	titleCode: string | null;
	civilityCode: string | null;
	firstName: string | null;
	lastName: string | null;
	pageAddress: string | null;
	pagePhone: string | null;
};

/**
 * The slots in `[from, to)` (any slot not over at `from` that starts before `to`), with their
 * place, department and page. A page is linked only while it is published: the practitioner
 * active and not withheld (a removal request being checked), and its page built.
 */
export async function readDutyEntries(
	sql: Sql,
	country: string,
	scope: DutyScope,
	window: { from: number; to: number },
	practitionerId: number | null = null,
): Promise<DutyEntries> {
	const where =
		scope.kind === "department"
			? sql`AND p.department_code = ${scope.place.code}`
			: scope.kind === "commune"
				? sql`AND (p.id = ${scope.place.id} OR p.parent_id = ${scope.place.id})`
				: sql``;
	const own = practitionerId === null ? sql`` : sql`AND d.practitioner_id = ${practitionerId}`;
	const rows = await sql<Row[]>`
		SELECT d.id, d.starts_at AS "startsAt", d.ends_at AS "endsAt", d.kind, d.source,
			d.source_key AS "sourceKey", d.name, d.address AS "rotaAddress",
			d.phone_public AS "rotaPhone", d.fetched_at AS "fetchedAt",
			p.id AS "placeId", p.kind AS "placeKind", p.code AS "placeCode", p.name AS "placeName",
			p.slug AS "placeSlug", p.department_code AS "placeDepartmentCode",
			dp.id AS "departmentId", dp.code AS "departmentCode", dp.name AS "departmentName",
			dp.slug AS "departmentSlug",
			pg.slug AS "pageSlug", pr.title_code AS "titleCode", pr.civility_code AS "civilityCode",
			pr.first_name AS "firstName", pr.last_name AS "lastName",
			site.address_line AS "pageAddress",
			-- The page's number only where its owner shows it; the rota's is the publisher's.
			CASE WHEN ${sql.unsafe(OWNER_SHOWS_PHONE("pr.id"))} THEN site.phone END AS "pagePhone"
		FROM directory.pharmacy_duty d
		JOIN directory.places p ON p.id = d.place_id
		LEFT JOIN directory.places dp ON dp.country = p.country AND dp.kind = 'department'
			AND dp.code = p.department_code
		LEFT JOIN directory.practitioners pr ON pr.id = d.practitioner_id AND pr.status = 'active'
			AND pr.withheld_at IS NULL
		LEFT JOIN directory.practitioner_pages pg ON pg.practitioner_id = pr.id
		LEFT JOIN LATERAL (
			SELECT a -> 'site' ->> 'addressLine' AS address_line, a -> 'site' ->> 'phone' AS phone
			FROM jsonb_array_elements(pg.payload -> 'activities') a
			WHERE jsonb_typeof(a -> 'site') = 'object'
			ORDER BY (a ->> 'isPrimary')::boolean DESC NULLS LAST
			LIMIT 1
		) site ON pg.slug IS NOT NULL
		WHERE d.country = ${country}
			AND d.ends_at > ${new Date(window.from).toISOString()}::timestamptz
			AND d.starts_at < ${new Date(window.to).toISOString()}::timestamptz ${where} ${own}
		ORDER BY d.starts_at, d.ends_at, d.name, d.id
	`;
	let fetchedAt: number | null = null;
	const entries = rows.flatMap((row): DutyEntry[] => {
		if (!isDutyKind(row.kind)) return [];
		const fetched = new Date(row.fetchedAt).getTime();
		if (fetchedAt === null || fetched > fetchedAt) fetchedAt = fetched;
		const page =
			row.pageSlug && row.firstName !== null && row.lastName !== null
				? {
						slug: row.pageSlug,
						titleCode: row.titleCode,
						civilityCode: row.civilityCode,
						firstName: row.firstName,
						lastName: row.lastName,
					}
				: null;
		return [
			{
				id: row.id,
				startsAt: new Date(row.startsAt).getTime(),
				endsAt: new Date(row.endsAt).getTime(),
				kind: row.kind,
				source: row.source,
				sourceKey: row.sourceKey,
				name: row.name,
				...dutyContact(
					{ address: row.rotaAddress, phone: row.rotaPhone },
					page ? { address: row.pageAddress, phone: row.pagePhone } : null,
				),
				place: {
					id: row.placeId,
					kind: row.placeKind,
					code: row.placeCode,
					name: row.placeName,
					slug: row.placeSlug,
					departmentCode: row.placeDepartmentCode,
				},
				department:
					row.departmentId !== null &&
					row.departmentCode !== null &&
					row.departmentName !== null &&
					row.departmentSlug !== null
						? {
								id: row.departmentId,
								kind: "department",
								code: row.departmentCode,
								name: row.departmentName,
								slug: row.departmentSlug,
								departmentCode: row.departmentCode,
							}
						: null,
				page,
			},
		];
	});
	return {
		entries,
		fetchedAt: fetchedAt === null ? null : new Date(fetchedAt).toISOString(),
	};
}

/** The window a page reads on the local day `day`: the day before to the last day it shows. */
export function dutyWindowOfDay(day: LocalDate, timeZone: string) {
	return dutyBoardWindow(localToInstant(parseLocalDate(day), 12 * 60, timeZone), timeZone);
}

/**
 * The slots of a market, department or commune a page shows on the local day `day` (the market's
 * time zone), from the day before to the last day shown. `day` is part of the cache key, so a
 * page never reads yesterday's window after midnight.
 */
export async function getDutyEntries(
	country: string,
	scope: DutyScope,
	day: LocalDate,
): Promise<DutyEntries> {
	"use cache";
	cacheLife(DUTY_CACHE_LIFE);
	cacheTag(
		scope.kind === "market" ? cacheTags.duty(country) : cacheTags.duty(country, scope.place.id),
		cacheTags.coarse.duty,
		// A linked page withheld or removed by an import stops being linked.
		cacheTags.coarse.practitioner,
	);
	const market = dutyMarketOf(country);
	if (!market || !hasDatabaseUrl()) return { entries: [], fetchedAt: null };
	return readDutyEntries(getSql(), country, scope, dutyWindowOfDay(day, market.timeZone));
}

/** One of a pharmacy's own duties, as its page prints it: local day and hours. */
export type PharmacyDutyDay = { id: number } & DutyHours;

/**
 * A pharmacy's own duties, for its page: from now to the last day a page of on-duty pharmacies
 * shows, each with its local day and hours. Read in its own cache (five minutes), so the rest of
 * the pharmacy's page keeps its long one, and computed in it: the page is prerendered, where a
 * date read outside a cache is refused. Tagged with the market's duty tag, which every refresh
 * that changes a slot queues (the place a rota names may not be the page's own place).
 */
export async function getPharmacyDuty(
	country: string,
	practitionerId: number,
): Promise<PharmacyDutyDay[]> {
	"use cache";
	cacheLife(DUTY_CACHE_LIFE);
	cacheTag(cacheTags.duty(country), cacheTags.coarse.duty);
	const market = dutyMarketOf(country);
	if (!market || !hasDatabaseUrl()) return [];
	const now = dutyClockNow();
	const window = dutyBoardWindow(now, market.timeZone, DUTY_BOARD_DAYS);
	const { entries } = await readDutyEntries(
		getSql(),
		country,
		{ kind: "market" },
		{ from: now, to: window.to },
		practitionerId,
	);
	return entries.map((entry) => ({ id: entry.id, ...dutyHours(entry, market.timeZone) }));
}

/**
 * The rotas of a market, as its registry credits them (name, publisher, licence, attribution):
 * those the `entries` of a page come from, or every rota of the market when it shows none.
 */
export function dutySourcesOf(
	country: string,
	entries: readonly Pick<DutyEntry, "source">[] = [],
): RegistrySource[] {
	const market = dutyMarketOf(country);
	if (!market) return [];
	const registries = countryAdapter(country).registries;
	const shown = new Set(entries.map((entry) => entry.source));
	const ids = shown.size > 0 ? market.sources.filter((id) => shown.has(id)) : market.sources;
	return ids.flatMap((id) => registries.filter((registry) => registry.id === id));
}

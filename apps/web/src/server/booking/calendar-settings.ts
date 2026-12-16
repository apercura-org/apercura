import {
	homeVisitPresets,
	isInseeCode,
	normalizeServiceArea,
	presetsForSpecialty,
} from "@apercura/core/booking";
import {
	parseLocalDate,
	parseLocalDateTime,
	parseLocalTime,
	timeZoneForDepartment,
} from "@apercura/core/time";
import type { Database } from "@apercura/db";
import {
	activities,
	appointmentTypes,
	availabilityExceptions,
	availabilityRules,
	calendars,
	places,
	practitioners,
	sites,
} from "@apercura/db/schema";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import type { Executor, Transaction } from "~/server/db-executor";
import { hashOpaqueToken, newOpaqueToken } from "~/server/phi";
import { siteAddressLine } from "~/server/queries/site-address";
import { hostedPlaces, hostingOf } from "~/server/structures/agendas/access";
import { findCalendar } from "./availability";
import { homeRoundsEnabled, patientMessagesEnabled, waitlistEnabled } from "./config";
import { BookingError, isUniqueViolation } from "./errors";
import { agendaRequirements } from "./gate";
import { areaCommunes, assertKnownCommunes, communesAround } from "./home-visit";
import { practitionerTransaction } from "./locks";
import { refreshNextFreeFor } from "./next-free";
import type { BookingRuntime } from "./runtime";
import { closeWaitlist } from "./waitlist/lifecycle";

/*
 * Calendar settings for owners (`calendar.*`): calendars per site (time zone
 * from the site's department), appointment types (from presets), weekly rules
 * and exceptions. Every query is scoped by the organization the membership
 * check injected.
 */

export interface CalendarSettingsInput {
	minNoticeMin?: number | undefined;
	horizonDays?: number | undefined;
	stepMin?: number | undefined;
	manualValidation?: boolean | undefined;
	acceptsNewPatients?: boolean | undefined;
	cancellationCutoffMin?: number | undefined;
	requirePhone?: boolean | undefined;
	askFirstVisit?: boolean | undefined;
	retentionDays?: number | undefined;
	publicInstructions?: string | null | undefined;
	icsFullNames?: boolean | undefined;
	/** "Offer the waiting list". */
	waitlistEnabled?: boolean | undefined;
	/** "Patients may write to the practice". */
	patientMessagesEnabled?: boolean | undefined;
}

function settingsPatch(input: CalendarSettingsInput) {
	// Without the feature the switch is not shown; it can still be turned off.
	if (input.waitlistEnabled && !waitlistEnabled()) {
		throw new BookingError("NOT_FOUND");
	}
	if (input.patientMessagesEnabled && !patientMessagesEnabled()) {
		throw new BookingError("NOT_FOUND");
	}
	return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

/** Presets of the practitioner's specialty, names translated (they become the owner's text). */
export async function presetsFor(
	db: Database,
	organizationId: string,
	practitionerId: number,
	locale: Locale,
) {
	const [row] = await db
		.select({ listingSlug: practitioners.listingSlug })
		.from(practitioners)
		.where(and(eq(practitioners.id, practitionerId), eq(practitioners.ownerOrgId, organizationId)))
		.limit(1);
	if (!row) {
		throw new BookingError("NOT_FOUND");
	}
	const t = createTranslator({ locale, messages: messagesFor(locale) });
	const slug = row.listingSlug ?? "";
	const presets = [
		...presetsForSpecialty(slug),
		...(homeRoundsEnabled() ? homeVisitPresets(slug) : []),
	];
	return presets.map((preset) => ({
		...preset,
		name: t(preset.nameKey as never),
	}));
}

export async function listCalendars(db: Database, organizationId: string) {
	const rows = await db
		.select()
		.from(calendars)
		.where(eq(calendars.organizationId, organizationId))
		.orderBy(asc(calendars.createdAt));
	if (rows.length === 0) {
		return [];
	}
	const ids = rows.map((row) => row.id);
	const [types, rules, exceptions] = await Promise.all([
		db
			.select()
			.from(appointmentTypes)
			.where(inArray(appointmentTypes.calendarId, ids))
			.orderBy(asc(appointmentTypes.position)),
		db.select().from(availabilityRules).where(inArray(availabilityRules.calendarId, ids)),
		db.select().from(availabilityExceptions).where(inArray(availabilityExceptions.calendarId, ids)),
	]);
	const communes = new Map(
		(await areaCommunes(db, [...new Set(types.flatMap((type) => type.serviceAreaCodes))])).map(
			(commune) => [commune.code, commune],
		),
	);
	return rows.map(({ icsTokenHash, icsTokenCreatedAt, ...calendar }) => ({
		...calendar,
		/** The private feed: whether a token is live, never the token or its hash. */
		feed: { active: icsTokenHash !== null, createdAt: icsTokenHash ? icsTokenCreatedAt : null },
		types: types
			.filter((type) => type.calendarId === calendar.id)
			.map((type) => ({
				...type,
				/** The service area of a home visit, with the names to print. */
				serviceArea: type.serviceAreaCodes.flatMap((code) => {
					const commune = communes.get(code);
					return commune ? [commune] : [];
				}),
			})),
		rules: rules.filter((rule) => rule.calendarId === calendar.id),
		exceptions: exceptions.filter((exception) => exception.calendarId === calendar.id),
	}));
}

/** The reasons a new calendar starts with. */
export async function addPresets(
	tx: Transaction,
	calendar: { id: string; organizationId: string },
	presets: Awaited<ReturnType<typeof presetsFor>>,
	homeCommunes: string[],
) {
	if (presets.length === 0) return;
	await tx.insert(appointmentTypes).values(
		presets.map((preset, position) => ({
			organizationId: calendar.organizationId,
			calendarId: calendar.id,
			name: preset.name,
			durationMin: preset.durationMin,
			beforeMin: preset.beforeMin,
			afterMin: preset.afterMin,
			audience: preset.audience,
			location: preset.location,
			travelMin: preset.location === "home" ? preset.travelMin : 0,
			serviceAreaCodes: preset.location === "home" ? homeCommunes : [],
			active: preset.location !== "home",
			position,
			presetKey: preset.nameKey,
		})),
	);
}

/**
 * Creates a draft calendar for a practitioner of the organization at one of their sites. The
 * time zone comes from the site's department (overseas departments have their own).
 */
export async function createCalendar(
	db: Database,
	organizationId: string,
	input: {
		practitionerId: number;
		siteId: number;
		withPresets: boolean;
		locale: Locale;
		settings?: CalendarSettingsInput;
	},
) {
	const [site] = await db
		.select({
			siteId: sites.id,
			departmentCode: places.departmentCode,
			placeKind: places.kind,
			placeCode: places.code,
		})
		.from(activities)
		.innerJoin(practitioners, eq(practitioners.id, activities.practitionerId))
		.innerJoin(sites, eq(sites.id, activities.siteId))
		.leftJoin(places, eq(places.id, sites.placeId))
		.where(
			and(
				eq(activities.practitionerId, input.practitionerId),
				eq(activities.siteId, input.siteId),
				isNull(activities.removedAt),
				eq(practitioners.ownerOrgId, organizationId),
			),
		)
		.limit(1);
	if (!site) {
		throw new BookingError("NOT_FOUND");
	}
	let timeZone: string;
	try {
		timeZone = timeZoneForDepartment(site.departmentCode ?? "");
	} catch {
		throw new BookingError("INVALID_INPUT", "UNKNOWN_TIME_ZONE");
	}
	const presets = input.withPresets
		? await presetsFor(db, organizationId, input.practitionerId, input.locale)
		: [];
	try {
		return await db.transaction(async (tx) => {
			const [calendar] = await tx
				.insert(calendars)
				.values({
					organizationId,
					practitionerId: input.practitionerId,
					siteId: input.siteId,
					timeZone,
					...settingsPatch(input.settings ?? {}),
				})
				.returning();
			if (!calendar) {
				throw new BookingError("NOT_FOUND");
			}
			// A home visit starts with the site's own commune and stays off until the practitioner
			// has checked its communes.
			const siteCommune =
				site.placeCode &&
				isInseeCode(site.placeCode) &&
				(site.placeKind === "commune" || site.placeKind === "arrondissement")
					? [site.placeCode]
					: [];
			await addPresets(tx, calendar, presets, siteCommune);
			return calendar;
		});
	} catch (error) {
		if (isUniqueViolation(error, "calendars_practitioner_site_org_uq")) {
			throw new BookingError("IDEMPOTENCY_CONFLICT", "CALENDAR_EXISTS");
		}
		throw error;
	}
}

export async function updateCalendar(
	rt: BookingRuntime,
	organizationId: string,
	calendarId: string,
	settings: CalendarSettingsInput,
) {
	const calendar = await findCalendar(rt.db, calendarId, { organizationId });
	const patch = settingsPatch(settings);
	if (Object.keys(patch).length > 0) {
		await rt.db.transaction(async (tx) => {
			await tx.update(calendars).set(patch).where(eq(calendars.id, calendar.id));
			if (settings.waitlistEnabled === false) {
				await closeWaitlist(tx, { calendarId: calendar.id }, rt.nowMs());
			}
		});
	}
	await refreshNextFreeFor(rt, calendar.practitionerId);
	return findCalendar(rt.db, calendarId, { organizationId });
}

/**
 * Whether an agenda may open where it is: one a structure runs, while the agreement with its
 * practitioner stands; a practice's, where no structure runs one, since one agenda takes bookings
 * at a place. Returns what it is to its organization (`hostingOf`).
 */
async function assertMayOpen(
	db: Executor,
	calendar: { id: string; organizationId: string; practitionerId: number; siteId: number },
) {
	const hosting = await hostingOf(db, calendar);
	if (
		hosting === "over" ||
		hosting === "ending" ||
		(hosting === null &&
			(await hostedPlaces(db, calendar.practitionerId)).includes(calendar.siteId))
	) {
		throw new BookingError("AGENDA_NOT_READY");
	}
	return hosting;
}

/**
 * Opens (`open`) or pauses the online agenda. Opening requires the agenda requirements (verified
 * claim, fees and payment methods), at least one active type and one opening window.
 */
export async function setCalendarStatus(
	rt: BookingRuntime,
	organizationId: string,
	calendarId: string,
	status: "open" | "paused",
) {
	const calendar = await findCalendar(rt.db, calendarId, { organizationId });
	if (status === "open") {
		const hosting = await assertMayOpen(rt.db, calendar);
		// A structure does not own the page its agenda opens on: what the practitioner states there.
		const requirements = await agendaRequirements(
			rt.db,
			hosting === "accepted" ? null : organizationId,
			calendar.practitionerId,
			new Date(rt.nowMs()),
		);
		const [type] = await rt.db
			.select({ id: appointmentTypes.id })
			.from(appointmentTypes)
			.where(and(eq(appointmentTypes.calendarId, calendar.id), eq(appointmentTypes.active, true)))
			.limit(1);
		const [rule] = await rt.db
			.select({ id: availabilityRules.id })
			.from(availabilityRules)
			.where(eq(availabilityRules.calendarId, calendar.id))
			.limit(1);
		const [openException] = await rt.db
			.select({ id: availabilityExceptions.id })
			.from(availabilityExceptions)
			.where(
				and(
					eq(availabilityExceptions.calendarId, calendar.id),
					eq(availabilityExceptions.kind, "open"),
				),
			)
			.limit(1);
		if (!requirements.ready || !type || (!rule && !openException)) {
			throw new BookingError("AGENDA_NOT_READY");
		}
	}
	try {
		await practitionerTransaction(rt.db, calendar.practitionerId, async (tx) => {
			// Again under the lock: an agreement may have started or ended in the meantime.
			if (status === "open") await assertMayOpen(tx, calendar);
			await tx
				.update(calendars)
				.set({
					status,
					...(status === "open" && !calendar.openedAt ? { openedAt: new Date(rt.nowMs()) } : {}),
				})
				.where(eq(calendars.id, calendar.id));
		});
	} catch (error) {
		// The other side opened its own at this place in the meantime.
		if (isUniqueViolation(error, "calendars_open_place_uq")) {
			throw new BookingError("AGENDA_NOT_READY");
		}
		throw error;
	}
	// Opening or pausing changes what the practitioner's page offers even when the slot does not.
	await refreshNextFreeFor(rt, calendar.practitionerId, { force: true });
	return { status };
}

export interface TypeInput {
	name: string;
	durationMin: number;
	beforeMin: number;
	afterMin: number;
	audience: "all" | "new" | "existing";
	position?: number | undefined;
	active?: boolean | undefined;
	/** `home`: a home visit, with its travel time and the communes it serves. */
	location?: "site" | "home" | undefined;
	travelMin?: number | undefined;
	serviceAreaCodes?: string[] | undefined;
}

/**
 * Home-visit fields of a type: the communes (known INSEE codes, at most 200) and the travel time.
 * A type at the site keeps neither. An active home visit needs at least one commune.
 */
async function homeVisitValues(
	rt: BookingRuntime,
	input: TypeInput,
	current: { location: string; travelMin: number; serviceAreaCodes: string[] } | null,
	active: boolean,
) {
	const location = input.location ?? current?.location ?? "site";
	if (location !== "home") {
		return { location: "site", travelMin: 0, serviceAreaCodes: [] as string[] };
	}
	let codes: string[];
	try {
		codes = normalizeServiceArea(input.serviceAreaCodes ?? current?.serviceAreaCodes ?? []);
	} catch {
		throw new BookingError("INVALID_INPUT", "INVALID_AREA");
	}
	if (active && codes.length === 0) {
		throw new BookingError("AREA_REQUIRED");
	}
	await assertKnownCommunes(rt.db, codes);
	return {
		location,
		travelMin: input.travelMin ?? current?.travelMin ?? 0,
		serviceAreaCodes: codes,
	};
}

export async function saveType(
	rt: BookingRuntime,
	organizationId: string,
	input: TypeInput & { calendarId: string; typeId?: string | undefined },
) {
	const calendar = await findCalendar(rt.db, input.calendarId, { organizationId });
	const [current] = input.typeId
		? await rt.db
				.select({
					active: appointmentTypes.active,
					location: appointmentTypes.location,
					travelMin: appointmentTypes.travelMin,
					serviceAreaCodes: appointmentTypes.serviceAreaCodes,
				})
				.from(appointmentTypes)
				.where(
					and(eq(appointmentTypes.id, input.typeId), eq(appointmentTypes.calendarId, calendar.id)),
				)
				.limit(1)
		: [];
	if (input.typeId && !current) {
		throw new BookingError("NOT_FOUND");
	}
	const active = input.active ?? current?.active ?? true;
	const values = {
		name: input.name.trim(),
		durationMin: input.durationMin,
		beforeMin: input.beforeMin,
		afterMin: input.afterMin,
		audience: input.audience,
		...(input.position === undefined ? {} : { position: input.position }),
		...(input.active === undefined ? {} : { active: input.active }),
		...(await homeVisitValues(rt, input, current ?? null, active)),
	};
	let saved: typeof appointmentTypes.$inferSelect | undefined;
	if (input.typeId) {
		[saved] = await rt.db
			.update(appointmentTypes)
			.set(values)
			.where(
				and(eq(appointmentTypes.id, input.typeId), eq(appointmentTypes.calendarId, calendar.id)),
			)
			.returning();
	} else {
		[saved] = await rt.db
			.insert(appointmentTypes)
			.values({ ...values, organizationId, calendarId: calendar.id })
			.returning();
	}
	if (!saved) {
		throw new BookingError("NOT_FOUND");
	}
	await refreshNextFreeFor(rt, calendar.practitionerId);
	return saved;
}

export interface RuleInput {
	weekday: number;
	startTime: string;
	endTime: string;
	typeIds?: string[] | undefined;
	validFrom?: string | null | undefined;
	validUntil?: string | null | undefined;
}

function assertRule(rule: RuleInput) {
	try {
		if (!Number.isInteger(rule.weekday) || rule.weekday < 1 || rule.weekday > 7) {
			throw new RangeError("weekday");
		}
		if (parseLocalTime(rule.endTime) <= parseLocalTime(rule.startTime)) {
			throw new RangeError("times");
		}
		if (rule.validFrom) parseLocalDate(rule.validFrom);
		if (rule.validUntil) parseLocalDate(rule.validUntil);
	} catch {
		throw new BookingError("INVALID_INPUT");
	}
}

async function assertTypeIds(
	db: Database,
	calendarId: string,
	typeIds: readonly string[],
): Promise<void> {
	if (typeIds.length === 0) {
		return;
	}
	const found = await db
		.select({ id: appointmentTypes.id })
		.from(appointmentTypes)
		.where(
			and(eq(appointmentTypes.calendarId, calendarId), inArray(appointmentTypes.id, [...typeIds])),
		);
	if (found.length !== new Set(typeIds).size) {
		throw new BookingError("INVALID_INPUT");
	}
}

/** Replaces every weekly rule of a calendar at once. */
export async function replaceRules(
	rt: BookingRuntime,
	organizationId: string,
	calendarId: string,
	rules: readonly RuleInput[],
) {
	const calendar = await findCalendar(rt.db, calendarId, { organizationId });
	rules.forEach(assertRule);
	await assertTypeIds(
		rt.db,
		calendar.id,
		rules.flatMap((rule) => rule.typeIds ?? []),
	);
	await rt.db.transaction(async (tx) => {
		await tx.delete(availabilityRules).where(eq(availabilityRules.calendarId, calendar.id));
		if (rules.length > 0) {
			await tx.insert(availabilityRules).values(
				rules.map((rule) => ({
					organizationId,
					calendarId: calendar.id,
					weekday: rule.weekday,
					startTime: rule.startTime,
					endTime: rule.endTime,
					typeIds: rule.typeIds ?? [],
					validFrom: rule.validFrom ?? null,
					validUntil: rule.validUntil ?? null,
				})),
			);
		}
	});
	await refreshNextFreeFor(rt, calendar.practitionerId);
	return { count: rules.length };
}

export type ExceptionInput =
	| {
			kind: "closed" | "open";
			span: "days";
			fromDate: string;
			untilDate: string;
			typeIds?: string[];
	  }
	| { kind: "closed" | "open"; span: "time"; from: string; until: string; typeIds?: string[] };

export async function addException(
	rt: BookingRuntime,
	organizationId: string,
	calendarId: string,
	exception: ExceptionInput,
) {
	const calendar = await findCalendar(rt.db, calendarId, { organizationId });
	try {
		if (exception.span === "days") {
			if (parseLocalDate(exception.untilDate).compare(parseLocalDate(exception.fromDate)) < 0) {
				throw new RangeError("order");
			}
		} else {
			const from = parseLocalDateTime(exception.from);
			const until = parseLocalDateTime(exception.until);
			const order = until.date.compare(from.date) || until.minutes - from.minutes;
			if (order <= 0) {
				throw new RangeError("order");
			}
		}
	} catch {
		throw new BookingError("INVALID_INPUT");
	}
	await assertTypeIds(rt.db, calendar.id, exception.typeIds ?? []);
	const [row] = await rt.db
		.insert(availabilityExceptions)
		.values({
			organizationId,
			calendarId: calendar.id,
			kind: exception.kind,
			span: exception.span,
			fromDate: exception.span === "days" ? exception.fromDate : null,
			untilDate: exception.span === "days" ? exception.untilDate : null,
			fromLocal: exception.span === "time" ? exception.from : null,
			untilLocal: exception.span === "time" ? exception.until : null,
			typeIds: exception.typeIds ?? [],
		})
		.returning();
	await refreshNextFreeFor(rt, calendar.practitionerId);
	return row;
}

export async function removeException(
	rt: BookingRuntime,
	organizationId: string,
	exceptionId: string,
) {
	const [row] = await rt.db
		.delete(availabilityExceptions)
		.where(
			and(
				eq(availabilityExceptions.id, exceptionId),
				eq(availabilityExceptions.organizationId, organizationId),
			),
		)
		.returning({ calendarId: availabilityExceptions.calendarId });
	if (!row) {
		throw new BookingError("NOT_FOUND");
	}
	const calendar = await findCalendar(rt.db, row.calendarId, { organizationId });
	await refreshNextFreeFor(rt, calendar.practitionerId);
	return { removed: true };
}

/** Most communes a radius may suggest at once. */
const AROUND_LIMIT = 60;

/**
 * `calendar.communesAround`: communes within `radiusKm` of the calendar's site, nearest first,
 * to fill a home visit's service area (the practitioner then keeps the ones they visit).
 */
export async function suggestAreaAround(
	db: Database,
	organizationId: string,
	calendarId: string,
	radiusKm: number,
) {
	const calendar = await findCalendar(db, calendarId, { organizationId });
	return communesAround(db, calendar.siteId, radiusKm, AROUND_LIMIT);
}

/** A bookable place of the practitioner, with the time zone its calendar would use. */
export interface SetupSite {
	siteId: number;
	name: string | null;
	addressLine: string | null;
	postcode: string | null;
	placeName: string | null;
	departmentCode: string | null;
	/** IANA zone from the department; null when the department is unknown (cannot be booked). */
	timeZone: string | null;
}

/**
 * `calendar.overview`: everything the booking settings page shows for the organization's
 * practitioner: their places (with the derived time zone), the calendars already set up, the
 * presets of their specialty and what opening the agenda still needs.
 */
export async function agendaOverview(
	db: Database,
	organizationId: string,
	locale: Locale,
	now: Date,
) {
	const [practitioner] = await db
		.select({ id: practitioners.id, listingSlug: practitioners.listingSlug })
		.from(practitioners)
		.where(
			and(eq(practitioners.ownerOrgId, organizationId), eq(practitioners.claimStatus, "claimed")),
		)
		.limit(1);
	if (!practitioner) {
		throw new BookingError("NOT_FOUND");
	}
	const siteRows = await db
		.select({
			siteId: sites.id,
			name: sql<string | null>`coalesce(${sites.name}, ${sites.finessName})`,
			addressLine: siteAddressLine,
			postcode: sites.postcode,
			placeName: places.name,
			departmentCode: places.departmentCode,
		})
		.from(activities)
		.innerJoin(sites, and(eq(sites.id, activities.siteId), isNull(sites.removedAt)))
		.leftJoin(places, eq(places.id, sites.placeId))
		.where(
			and(
				eq(activities.practitionerId, practitioner.id),
				isNull(activities.removedAt),
				inArray(activities.practiceKind, ["office", "health_center", "hospital"]),
			),
		)
		.orderBy(desc(activities.isPrimary), asc(activities.id));
	const seen = new Set<number>();
	const bookableSites: SetupSite[] = [];
	for (const row of siteRows) {
		if (seen.has(row.siteId)) continue;
		seen.add(row.siteId);
		let timeZone: string | null = null;
		try {
			timeZone = row.departmentCode ? timeZoneForDepartment(row.departmentCode) : null;
		} catch {
			timeZone = null;
		}
		bookableSites.push({ ...row, timeZone });
	}
	const [calendarList, presets, requirements, hosted] = await Promise.all([
		listCalendars(db, organizationId),
		presetsFor(db, organizationId, practitioner.id, locale),
		agendaRequirements(db, organizationId, practitioner.id, now),
		hostedPlaces(db, practitioner.id),
	]);
	return {
		practitionerId: practitioner.id,
		// A place whose agenda a structure runs is not theirs to set up; an agenda they already had
		// there stays listed, paused, for what it still holds.
		sites: bookableSites.filter(
			({ siteId }) =>
				!hosted.includes(siteId) || calendarList.some((calendar) => calendar.siteId === siteId),
		),
		calendars: calendarList,
		presets,
		requirements,
		/** Whether calendars have the switch "Offer the waiting list" (FEATURE_WAITLIST). */
		waitlistOffered: waitlistEnabled(),
		/** Whether they have "Patients may write to the practice" (FEATURE_PATIENT_MESSAGES). */
		patientMessagesOffered: patientMessagesEnabled(),
	};
}

/**
 * `calendar.overview` of an agenda a structure runs: the same, for that calendar only. The fees,
 * the payment methods and the verified claim are read from the practitioner's own page.
 */
export async function hostedOverview(
	db: Database,
	organizationId: string,
	calendarId: string,
	now: Date,
) {
	const calendar = await findCalendar(db, calendarId, { organizationId });
	if ((await hostingOf(db, calendar)) !== "accepted") throw new BookingError("NOT_FOUND");
	const [site] = await db
		.select({
			siteId: sites.id,
			name: sql<string | null>`coalesce(${sites.name}, ${sites.finessName})`,
			addressLine: siteAddressLine,
			postcode: sites.postcode,
			placeName: places.name,
			departmentCode: places.departmentCode,
		})
		.from(sites)
		.leftJoin(places, eq(places.id, sites.placeId))
		.where(eq(sites.id, calendar.siteId));
	const [calendarList, requirements] = await Promise.all([
		listCalendars(db, organizationId),
		agendaRequirements(db, null, calendar.practitionerId, now),
	]);
	const bookableSites: SetupSite[] = site ? [{ ...site, timeZone: calendar.timeZone }] : [];
	return {
		practitionerId: calendar.practitionerId,
		sites: bookableSites,
		calendars: calendarList.filter((item) => item.id === calendar.id),
		presets: [] as Awaited<ReturnType<typeof presetsFor>>,
		requirements,
		waitlistOffered: waitlistEnabled(),
		patientMessagesOffered: patientMessagesEnabled(),
	};
}

/**
 * Issues a new private feed token for a calendar (the previous link stops working at once).
 * The token is returned once; only its SHA-256 is stored.
 */
export async function rotateFeedToken(
	rt: BookingRuntime,
	organizationId: string,
	calendarId: string,
) {
	const calendar = await findCalendar(rt.db, calendarId, { organizationId });
	const token = newOpaqueToken();
	await rt.db
		.update(calendars)
		.set({ icsTokenHash: hashOpaqueToken(token), icsTokenCreatedAt: new Date(rt.nowMs()) })
		.where(eq(calendars.id, calendar.id));
	return { token };
}

/** Turns the private feed off: the current link answers 404 from now on. */
export async function revokeFeedToken(
	rt: BookingRuntime,
	organizationId: string,
	calendarId: string,
) {
	const calendar = await findCalendar(rt.db, calendarId, { organizationId });
	await rt.db
		.update(calendars)
		.set({ icsTokenHash: null, icsTokenCreatedAt: null })
		.where(eq(calendars.id, calendar.id));
	return { revoked: true as const };
}

import "server-only";
import {
	type NewPatientsStatus,
	newPatientsShownUntil,
	ownerStatesNewPatients,
	statesFamilyDoctor,
} from "@apercura/core/new-patients";
import {
	type AbsencePhase,
	absencePhase,
	absencesConflict,
	checkOpeningWeek,
	hasOpeningHours,
	SCHEDULE_LIMITS,
} from "@apercura/core/schedule";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { instantToLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import {
	practitionerAbsences,
	practitionerNewPatients,
	practitionerOpeningHours,
} from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import type { AbsenceData, NewPatientsData, OpeningHoursData } from "~/lib/schedule-schema";
import { bookingEnabled } from "../booking/config";
import { practitionerTransaction } from "../booking/locks";
import { cacheTags } from "../cache-tags";
import { peopleAskingNear } from "../new-patient-alerts/counts";
import { expireTag, type Revalidate } from "../refresh";
import { type PlaceHours, SCHEDULE_PRACTICE_KINDS } from "./read";
import { scheduleTimeZone } from "./time-zone";

/*
 * Opening hours, whether new patients are taken, and absences, entered by the owner of a claimed
 * page (`/pro/horaires`). The practitioner always comes from the organization the membership middleware checked.
 */

export class ScheduleError extends Error {
	constructor(readonly code: "NOT_FOUND" | "NOT_APPLICABLE" | "OVERLAP" | "PAST" | "TOO_MANY") {
		super(code);
		this.name = "ScheduleError";
	}
}

type PlaceRow = {
	siteId: number;
	name: string | null;
	addressLine: string | null;
	postcode: string | null;
	placeName: string | null;
	practiceKind: string;
	hidden: boolean;
	country: string;
	listingSlug: string | null;
	regionCode: string | null;
	/** The page is an establishment's, managed by its structure (FEATURE_STRUCTURES). */
	isStructure: boolean;
};

/** The places the owner can speak for, primary first, those hidden from the page included. */
async function placesOf(db: Pick<Database, "$client">, practitionerId: number) {
	const rows = await db.$client<PlaceRow[]>`
		SELECT s.id AS "siteId", coalesce(s.name, s.finess_name) AS name,
			coalesce(s.geo_address_line, s.address_line) AS "addressLine", s.postcode,
			pl.name AS "placeName", a.practice_kind AS "practiceKind", a.hidden,
			p.country, p.listing_slug AS "listingSlug", pl.department_code AS "regionCode",
			p.id_scheme = ${FR_FINESS_SCHEME} AS "isStructure"
		FROM directory.activities a
		JOIN directory.practitioners p ON p.id = a.practitioner_id
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		WHERE a.practitioner_id = ${practitionerId} AND a.removed_at IS NULL
			AND a.practice_kind = ANY (${[...SCHEDULE_PRACTICE_KINDS]}::text[])
		ORDER BY a.hidden, a.is_primary DESC, a.id
	`;
	const seen = new Set<number>();
	return [...rows].filter((row) => !seen.has(row.siteId) && seen.add(row.siteId));
}

/** The time zone an absence's days are read in: its place's, else the first place's. */
function zoneOf(places: readonly PlaceRow[], siteId: number | null): string {
	const place = places.find((item) => item.siteId === siteId) ?? places[0];
	return scheduleTimeZone(place?.country ?? "FR", place?.regionCode ?? null);
}

const todayIn = (timeZone: string, nowMs: number) => instantToLocalDate(nowMs, timeZone).toString();

/** Everything `/pro/horaires` shows. */
export async function scheduleEditorData(
	db: Database,
	input: { organizationId: string; practitionerId: number; nowMs: number },
) {
	const { organizationId, practitionerId, nowMs } = input;
	const now = new Date(nowMs).toISOString();
	const [places, hours, statements, agendas, absences, [page]] = await Promise.all([
		placesOf(db, practitionerId),
		db.$client<PlaceHours[]>`
			SELECT site_id AS "siteId", hours AS week, by_appointment_only AS "byAppointmentOnly", note
			FROM directory.practitioner_opening_hours WHERE practitioner_id = ${practitionerId}
		`,
		db
			.select({
				siteId: practitionerNewPatients.siteId,
				status: practitionerNewPatients.status,
				asFamilyDoctor: practitionerNewPatients.asFamilyDoctor,
				confirmedAt: practitionerNewPatients.confirmedAt,
			})
			.from(practitionerNewPatients)
			.where(eq(practitionerNewPatients.practitionerId, practitionerId)),
		// Whether a place's open agendas let a new patient book, where online booking runs.
		bookingEnabled()
			? db.$client<{ siteId: number; acceptsNewPatients: boolean }[]>`
				SELECT site_id AS "siteId", bool_or(accepts_new_patients) AS "acceptsNewPatients"
				FROM care.calendars
				WHERE practitioner_id = ${practitionerId} AND organization_id = ${organizationId}
					AND status = 'open'
				GROUP BY site_id
			`
			: [],
		// Appointments already taken on the days of an absence, each read in its agenda's time zone:
		// how many, never whose.
		db.$client<
			{
				id: number;
				siteId: number | null;
				startsOn: string;
				endsOn: string;
				note: string | null;
				blocksBooking: boolean;
				appointments: number;
				firstAppointmentOn: string | null;
			}[]
		>`
			SELECT x.id, x.site_id AS "siteId", x.starts_on::text AS "startsOn",
				x.ends_on::text AS "endsOn", x.note, x.blocks_booking AS "blocksBooking",
				count(a.day)::integer AS appointments, min(a.day)::text AS "firstAppointmentOn"
			FROM directory.practitioner_absences x
			LEFT JOIN LATERAL (
				SELECT (ap.starts_at AT TIME ZONE c.time_zone)::date AS day
				FROM care.appointments ap
				JOIN care.calendars c ON c.id = ap.calendar_id
				WHERE ap.practitioner_id = x.practitioner_id
					AND ap.organization_id = ${organizationId} AND ap.kind = 'appointment'
					AND (ap.status = 'confirmed'
						OR (ap.status = 'pending' AND ap.expires_at > ${now}::timestamptz))
					AND ap.starts_at >= ${now}::timestamptz
					AND (x.site_id IS NULL OR c.site_id = x.site_id)
			) a ON a.day BETWEEN x.starts_on AND x.ends_on
			WHERE x.practitioner_id = ${practitionerId}
			GROUP BY x.id
			ORDER BY x.starts_on, x.id
		`,
		db.$client<{ published: boolean; agenda: boolean }[]>`
			SELECT EXISTS (
					SELECT 1 FROM directory.practitioner_profiles
					WHERE practitioner_id = ${practitionerId} AND published_at IS NOT NULL
				) AS published,
				EXISTS (
					SELECT 1 FROM care.calendars
					WHERE practitioner_id = ${practitionerId} AND organization_id = ${organizationId}
				) AS agenda
		`,
	]);
	const asking = await peopleAskingNear(db, {
		practitionerId,
		siteIds: places.map((place) => place.siteId),
		nowMs,
	});
	return {
		published: page?.published ?? false,
		/** The practice has a booking agenda: whether an absence closes it means something. */
		hasAgenda: page?.agenda ?? false,
		/** Today at the first place: the earliest last day of a new absence. */
		today: todayIn(zoneOf(places, null), nowMs),
		/**
		 * The owner says whether they take new patients, and as a family doctor (France's GPs):
		 * a practitioner's statement, never a structure's.
		 */
		statesNewPatients: places.some(
			(place) => !place.isStructure && ownerStatesNewPatients(place.country, place.listingSlug),
		),
		statesFamilyDoctor: places.some((place) =>
			statesFamilyDoctor(place.country, place.listingSlug),
		),
		places: places.map(
			({ country: _, listingSlug: __, regionCode: ___, isStructure: ____, ...place }) => {
				const stated = hours.find((item) => item.siteId === place.siteId);
				const statement = statements.find((item) => item.siteId === place.siteId);
				const agenda = agendas.find((item) => item.siteId === place.siteId);
				const until = statement ? newPatientsShownUntil(statement.confirmedAt.getTime()) : null;
				const zone = zoneOf(places, place.siteId);
				return {
					...place,
					week: checkOpeningWeek(stated?.week).week,
					byAppointmentOnly: stated?.byAppointmentOnly ?? false,
					note: stated?.note ?? null,
					newPatients:
						statement && until !== null
							? {
									status: statement.status as NewPatientsStatus,
									asFamilyDoctor: statement.asFamilyDoctor,
									statedOn: todayIn(zone, statement.confirmedAt.getTime()),
									shownUntil: todayIn(zone, until),
									/** No longer shown: not confirmed in time. */
									lapsed: until <= nowMs,
								}
							: null,
					/** People who asked to be told of new patients taken near here: rounded, null under 5. */
					asking: asking.get(place.siteId) ?? null,
					/** Online booking does the opposite of what is stated. */
					agendaDisagrees: Boolean(
						statement && agenda && agenda.acceptsNewPatients !== (statement.status === "open"),
					),
				};
			},
		),
		absences: [...absences]
			.map((absence) => ({
				...absence,
				phase: absencePhase(absence, todayIn(zoneOf(places, absence.siteId), nowMs)),
			}))
			.filter((absence) => absence.phase !== "ended"),
	};
}

export type ScheduleEditorData = Awaited<ReturnType<typeof scheduleEditorData>>;

/** Saves the hours of one place; nothing stated deletes them. */
export async function saveOpeningHours(
	db: Database,
	practitionerId: number,
	input: OpeningHoursData,
) {
	const places = await placesOf(db, practitionerId);
	if (!places.some((place) => place.siteId === input.siteId)) throw new ScheduleError("NOT_FOUND");
	if (!hasOpeningHours(input.week) && !input.byAppointmentOnly && !input.note) {
		await db
			.delete(practitionerOpeningHours)
			.where(
				and(
					eq(practitionerOpeningHours.practitionerId, practitionerId),
					eq(practitionerOpeningHours.siteId, input.siteId),
				),
			);
		return;
	}
	const values = {
		hours: input.week,
		byAppointmentOnly: input.byAppointmentOnly,
		note: input.note,
		updatedAt: new Date(),
	};
	await db
		.insert(practitionerOpeningHours)
		.values({ practitionerId, siteId: input.siteId, ...values })
		.onConflictDoUpdate({
			target: [practitionerOpeningHours.practitionerId, practitionerOpeningHours.siteId],
			set: values,
		});
}

/**
 * States whether new patients are taken at one place, as of now; null states nothing any more.
 * Confirming is stating the same again: its date, the reminder and the 90 days start over.
 */
export async function saveNewPatients(
	db: Database,
	input: { practitionerId: number; nowMs: number; statement: NewPatientsData },
) {
	const { practitionerId, nowMs } = input;
	const { siteId, status, asFamilyDoctor } = input.statement;
	const place = (await placesOf(db, practitionerId)).find((item) => item.siteId === siteId);
	if (!place) throw new ScheduleError("NOT_FOUND");
	if (status === null) {
		await db
			.delete(practitionerNewPatients)
			.where(
				and(
					eq(practitionerNewPatients.practitionerId, practitionerId),
					eq(practitionerNewPatients.siteId, siteId),
				),
			);
		return;
	}
	if (
		!ownerStatesNewPatients(place.country, place.listingSlug) ||
		(asFamilyDoctor !== null && !statesFamilyDoctor(place.country, place.listingSlug))
	) {
		throw new ScheduleError("NOT_APPLICABLE");
	}
	const now = new Date(nowMs);
	const values = {
		status,
		asFamilyDoctor,
		confirmedAt: now,
		remindedAt: null,
		lapsedAt: null,
		updatedAt: now,
	};
	await db
		.insert(practitionerNewPatients)
		.values({ practitionerId, siteId, ...values })
		.onConflictDoUpdate({
			target: [practitionerNewPatients.practitionerId, practitionerNewPatients.siteId],
			set: values,
		});
}

/**
 * Adds or changes an absence. Under the practitioner's lock, so two requests at once cannot both
 * find the days free.
 */
export async function saveAbsence(
	db: Database,
	input: { practitionerId: number; userId: string; nowMs: number; absence: AbsenceData },
): Promise<{ id: number }> {
	const { practitionerId, userId, nowMs } = input;
	const { id, ...absence } = input.absence;
	const places = await placesOf(db, practitionerId);
	if (absence.siteId !== null && !places.some((place) => place.siteId === absence.siteId)) {
		throw new ScheduleError("NOT_FOUND");
	}
	const phase: AbsencePhase = absencePhase(absence, todayIn(zoneOf(places, absence.siteId), nowMs));
	if (phase === "ended") throw new ScheduleError("PAST");
	return practitionerTransaction(db, practitionerId, async (tx) => {
		const existing = await tx
			.select({
				id: practitionerAbsences.id,
				siteId: practitionerAbsences.siteId,
				startsOn: practitionerAbsences.startsOn,
				endsOn: practitionerAbsences.endsOn,
			})
			.from(practitionerAbsences)
			.where(eq(practitionerAbsences.practitionerId, practitionerId));
		if (id !== null && !existing.some((row) => row.id === id)) throw new ScheduleError("NOT_FOUND");
		const others = existing.filter((row) => row.id !== id);
		if (others.some((row) => absencesConflict(row, absence))) throw new ScheduleError("OVERLAP");
		// The caller expires the pages at once: they show this phase from now on.
		const values = { ...absence, displayedPhase: phase, updatedAt: new Date(nowMs) };
		if (id !== null) {
			await tx
				.update(practitionerAbsences)
				// Theirs from now on, even if a replacement entered it.
				.set({ ...values, enteredForEngagement: false })
				.where(eq(practitionerAbsences.id, id));
			return { id };
		}
		if (others.length >= SCHEDULE_LIMITS.absences) throw new ScheduleError("TOO_MANY");
		const [row] = await tx
			.insert(practitionerAbsences)
			.values({ ...values, practitionerId, createdBy: userId })
			.returning({ id: practitionerAbsences.id });
		if (!row) throw new ScheduleError("NOT_FOUND");
		return row;
	});
}

export async function deleteAbsence(db: Database, practitionerId: number, id: number) {
	const deleted = await db
		.delete(practitionerAbsences)
		.where(
			and(eq(practitionerAbsences.id, id), eq(practitionerAbsences.practitionerId, practitionerId)),
		)
		.returning({ id: practitionerAbsences.id });
	if (deleted.length === 0) throw new ScheduleError("NOT_FOUND");
}

/**
 * The pages that print a practitioner's schedule: their own, and the lists that hold them, which
 * take the `schedule` tag only once they know of an absence or a statement about new patients. The page's read model is not
 * rebuilt: none of this is in it.
 */
export function expireSchedulePages(practitionerId: number, revalidate: Revalidate = expireTag) {
	revalidate(cacheTags.practitioner(practitionerId));
	revalidate(cacheTags.schedule(practitionerId));
}

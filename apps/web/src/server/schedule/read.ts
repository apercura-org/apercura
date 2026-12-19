import {
	type NewPatientsStatus,
	newPatientsShownSince,
	newPatientsShownUntil,
} from "@apercura/core/new-patients";
import {
	type AbsencePhase,
	absencePhase,
	awayUntil,
	checkDayRanges,
	checkOpeningWeek,
	DATED_VIEW_DAYS,
	type DayView,
	type HoursException,
	type OpeningWeek,
	type ViewAbsence,
	weekView,
} from "@apercura/core/schedule";
import { instantToLocalDate, localToInstant } from "@apercura/core/time";
import type { Sql } from "@apercura/db";
import { replacementOfAbsence, type ShownReplacement } from "../locum/handover/public-name";
import { scheduleTimeZone } from "./time-zone";

/*
 * What an owner stated about their presence, as the public pages print it on a civil day. One
 * reader for the practitioner page, the result cards, the MCP server and the jobs, so none of
 * them can disagree about the day an absence starts or a statement goes.
 */

/** The places an owner can speak for: those of the page editor (`editorData`). */
export const SCHEDULE_PRACTICE_KINDS = ["office", "health_center", "hospital"] as const;

export const statesHours = (practiceKind: string): boolean =>
	(SCHEDULE_PRACTICE_KINDS as readonly string[]).includes(practiceKind);

/** Who receives the patients on a day of the dated view, as the page names them. */
export type DayLocum = {
	name: string;
	/** Their page while it is online, else null: the name is printed without a link. */
	slug: string | null;
	/** Profession code a student without a page is studying for, else null. */
	student: string | null;
};

/** One day of a place's dated view (`weekView`). */
export type PlaceDay = DayView<DayLocum>;

export type PlaceHours = {
	siteId: number;
	week: OpeningWeek;
	byAppointmentOnly: boolean;
	note: string | null;
	/** Shown closed on public holidays. */
	closesOnHolidays: boolean;
	/** The next {@link DATED_VIEW_DAYS} days from today at the place, each with its hours. */
	days: PlaceDay[];
};

/** Whether a place takes new patients, while the statement is shown. */
export type PlaceNewPatients = {
	siteId: number;
	status: NewPatientsStatus;
	/** As their family doctor too (France's general practitioners); null when not said. */
	asFamilyDoctor: boolean | null;
	/** The civil day it was last confirmed, in the place's time zone. */
	statedOn: string;
};

export type ShownAbsence = {
	id: number;
	/** Null: every place. */
	siteId: number | null;
	startsOn: string;
	endsOn: string;
	note: string | null;
	phase: Extract<AbsencePhase, "announced" | "running">;
	/** Who receives the patients meanwhile, until their last day. Only the page itself names them. */
	replacement: ShownReplacement | null;
};

export type PractitionerSchedule = {
	practitionerId: number;
	hours: PlaceHours[];
	/** The places whose owner said, less than 90 days ago, whether they take new patients. */
	newPatients: PlaceNewPatients[];
	/** Running, or starting within 30 days; soonest first. */
	absences: ShownAbsence[];
	/** Last day of the absence that covers every place today, else null. */
	awayUntil: string | null;
	/**
	 * An absence is still to be announced, running or to end: what the pages print changes with
	 * the day, so whoever caches this takes the `schedule` tag the job sends.
	 */
	changesWithDay: boolean;
	/** The instant the first of `newPatients` goes unless it is confirmed again, else null. */
	newPatientsUntil: number | null;
	/**
	 * The next local midnight at one of the places with hours, when their dated view moves on a
	 * day; null without hours.
	 */
	daysUntil: number | null;
};

/** A place's stated hours as the query reads them: the exceptions of the days the view prints. */
type StoredHours = Omit<PlaceHours, "days"> & {
	exceptions: { day: string; ranges: unknown; note: string | null }[];
};

type ScheduleRow = {
	id: number;
	country: string;
	places: { siteId: number; regionCode: string | null }[];
	hours: StoredHours[];
	newPatients: (Omit<PlaceNewPatients, "statedOn"> & { confirmedMs: number })[];
	absences: {
		id: number;
		siteId: number | null;
		startsOn: string;
		endsOn: string;
		note: string | null;
		replacement: ShownReplacement | null;
	}[];
};

/**
 * The places an owner's statements are shown for, as joined rows to select from: the
 * practitioner `p` (claimed, owned, its profile `pr` published), the activity `a` its owner does
 * not hide and its site `s`. A site may come more than once, once per activity there.
 */
export const shownPlaces = (sql: Sql) => sql`
	directory.practitioners p
	JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
		AND pr.published_at IS NOT NULL AND p.claim_status = 'claimed' AND p.owner_org_id IS NOT NULL
		AND p.status = 'active' AND p.withheld_at IS NULL
	JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		AND NOT a.hidden AND a.practice_kind = ANY (${[...SCHEDULE_PRACTICE_KINDS]}::text[])
	JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
`;

/** The condition that a statement `n` (`practitioner_new_patients`) is still shown at `nowMs`. */
export const stillShown = (sql: Sql, nowMs: number) =>
	sql`n.confirmed_at > ${new Date(newPatientsShownSince(nowMs)).toISOString()}::timestamptz`;

/**
 * The schedules the public pages may show among `ids`: claimed, owned and published pages with
 * hours, an absence or a statement about new patients, at the places their owner shows. Nothing
 * for any other id.
 */
export async function readSchedules(
	sql: Sql,
	ids: readonly number[],
	nowMs: number,
): Promise<PractitionerSchedule[]> {
	if (ids.length === 0) return [];
	// A civil day is over at the latest half a day after it is in UTC: one day of margin.
	const ended = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
	const rows = await sql<ScheduleRow[]>`
		WITH shown AS (
			SELECT DISTINCT ON (a.practitioner_id, a.site_id) a.practitioner_id, a.site_id,
				a.is_primary, a.id AS activity_id, pl.department_code
			FROM ${shownPlaces(sql)}
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE p.id = ANY (${[...ids]}::integer[])
			ORDER BY a.practitioner_id, a.site_id, a.is_primary DESC, a.id
		), stated AS (
			SELECT p.id, p.country,
				(SELECT jsonb_agg(jsonb_build_object('siteId', sh.site_id,
						'regionCode', sh.department_code) ORDER BY sh.is_primary DESC, sh.activity_id)
					FROM shown sh WHERE sh.practitioner_id = p.id) AS places,
				coalesce((SELECT jsonb_agg(jsonb_build_object('siteId', h.site_id, 'week', h.hours,
						'byAppointmentOnly', h.by_appointment_only, 'note', h.note,
						'closesOnHolidays', h.closes_on_holidays,
						'exceptions', coalesce((SELECT jsonb_agg(jsonb_build_object('day', e.day,
								'ranges', e.ranges, 'note', e.note) ORDER BY e.day)
							FROM directory.practitioner_hours_exceptions e
							WHERE e.practitioner_id = h.practitioner_id AND e.site_id = h.site_id
								AND e.day BETWEEN ${ended}::date AND ${ended}::date + ${DATED_VIEW_DAYS + 2}::integer),
							'[]'::jsonb)) ORDER BY h.site_id)
					FROM directory.practitioner_opening_hours h
					JOIN shown sh ON sh.practitioner_id = h.practitioner_id AND sh.site_id = h.site_id
					WHERE h.practitioner_id = p.id), '[]'::jsonb) AS hours,
				coalesce((SELECT jsonb_agg(jsonb_build_object('siteId', n.site_id, 'status', n.status,
						'asFamilyDoctor', n.as_family_doctor, 'confirmedMs',
						floor(extract(epoch FROM n.confirmed_at) * 1000)) ORDER BY n.site_id)
					FROM directory.practitioner_new_patients n
					JOIN shown sh ON sh.practitioner_id = n.practitioner_id AND sh.site_id = n.site_id
					WHERE n.practitioner_id = p.id AND ${stillShown(sql, nowMs)}), '[]'::jsonb)
					AS "newPatients",
				coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'siteId', x.site_id,
						'startsOn', x.starts_on, 'endsOn', x.ends_on, 'note', x.note,
						'replacement', ${replacementOfAbsence(sql)})
						ORDER BY x.starts_on, x.id)
					FROM directory.practitioner_absences x
					WHERE x.practitioner_id = p.id AND x.ends_on >= ${ended}::date
						AND (x.site_id IS NULL OR EXISTS (
							SELECT 1 FROM shown sh
							WHERE sh.practitioner_id = x.practitioner_id AND sh.site_id = x.site_id
						))), '[]'::jsonb) AS absences
			FROM directory.practitioners p
			WHERE p.id IN (SELECT practitioner_id FROM shown)
		)
		SELECT * FROM stated
		WHERE hours <> '[]'::jsonb OR "newPatients" <> '[]'::jsonb OR absences <> '[]'::jsonb
		ORDER BY id
	`;
	return rows.map((row) => scheduleOf(row, nowMs));
}

function scheduleOf(row: ScheduleRow, nowMs: number): PractitionerSchedule {
	const placeOf = (siteId: number | null) =>
		row.places.find((place) => place.siteId === siteId) ?? row.places[0];
	const zoneOf = (siteId: number | null) =>
		scheduleTimeZone(row.country, placeOf(siteId)?.regionCode ?? null);
	const absences = row.absences.map((absence) => {
		const today = instantToLocalDate(nowMs, zoneOf(absence.siteId)).toString();
		const { replacement } = absence;
		return {
			...absence,
			phase: absencePhase(absence, today),
			replacement: replacement && replacement.endsOn >= today ? replacement : null,
		};
	});
	// The dated view reads every absence not over, announced or not (it prints 14 days, inside the
	// 30 an absence is announced), and its replacement's own days.
	const viewAbsences: ViewAbsence<DayLocum>[] = absences.map((absence) => ({
		siteId: absence.siteId,
		startsOn: absence.startsOn,
		endsOn: absence.endsOn,
		note: absence.note,
		locum: absence.replacement
			? {
					who: {
						name: absence.replacement.name,
						slug: absence.replacement.slug,
						student: absence.replacement.student,
					},
					dates: absence.replacement.dates ?? [],
				}
			: null,
	}));
	const midnights: number[] = [];
	const hours = row.hours.map(({ exceptions, ...stored }): PlaceHours => {
		const week = checkOpeningWeek(stored.week).week;
		const zone = zoneOf(stored.siteId);
		const today = instantToLocalDate(nowMs, zone);
		midnights.push(localToInstant(today.add({ days: 1 }), 0, zone));
		return {
			...stored,
			week,
			days: weekView({
				practitioner: { absences: viewAbsences },
				place: {
					siteId: stored.siteId,
					country: row.country,
					regionCode: placeOf(stored.siteId)?.regionCode ?? null,
					week,
					closesOnHolidays: stored.closesOnHolidays,
					exceptions: exceptions.flatMap((exception): HoursException[] => {
						const { ranges } = checkDayRanges(exception.ranges);
						return ranges ? [{ date: exception.day, ranges, note: exception.note }] : [];
					}),
				},
				from: today.toString(),
				days: DATED_VIEW_DAYS,
			}),
		};
	});
	const confirmed = row.newPatients.map((statement) => statement.confirmedMs);
	return {
		practitionerId: row.id,
		newPatients: row.newPatients.map(({ confirmedMs, ...statement }) => ({
			...statement,
			statedOn: instantToLocalDate(confirmedMs, zoneOf(statement.siteId)).toString(),
		})),
		newPatientsUntil: confirmed.length > 0 ? newPatientsShownUntil(Math.min(...confirmed)) : null,
		hours,
		daysUntil: midnights.length > 0 ? Math.min(...midnights) : null,
		absences: absences.filter(
			(absence): absence is ShownAbsence =>
				absence.phase === "announced" || absence.phase === "running",
		),
		awayUntil: awayUntil(
			absences,
			row.places.map((place) => place.siteId),
		),
		changesWithDay: absences.some((absence) => absence.phase !== "ended"),
	};
}

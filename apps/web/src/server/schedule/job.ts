import { type AbsencePhase, absencePhase } from "@apercura/core/schedule";
import { instantToLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { cacheTags } from "../cache-tags";
import { SCHEDULE_PRACTICE_KINDS, shownPlaces } from "./read";
import { scheduleTimeZone } from "./time-zone";

/** Absences are deleted this long after their last day: nothing shows them any more. */
export const ABSENCE_RETENTION_DAYS = 90;

type AbsenceRow = {
	id: number;
	practitionerId: number;
	startsOn: string;
	endsOn: string;
	displayedPhase: AbsencePhase;
	country: string;
	regionCode: string | null;
};

/**
 * Expires the cached pages of the practitioners whose absence is announced, starts or ends with
 * the civil day of its place, so it shows and goes on time without a visit. What the pages were
 * last told is kept on the row (`displayed_phase`) and written only once the app took every tag:
 * a second run does nothing, and a run that could not reach the app is made again by the next.
 *
 * Then deletes the absences whose last day is {@link ABSENCE_RETENTION_DAYS} days old.
 */
export async function refreshAbsences(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number>,
) {
	const sql = db.$client;
	const rows = await sql<AbsenceRow[]>`
		SELECT x.id, x.practitioner_id AS "practitionerId", x.starts_on::text AS "startsOn",
			x.ends_on::text AS "endsOn", x.displayed_phase AS "displayedPhase", p.country,
			-- The place's region, or for every place that of the first one shown, as readSchedules.
			(SELECT pl.department_code FROM directory.activities a
				JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
				LEFT JOIN directory.places pl ON pl.id = s.place_id
				WHERE a.practitioner_id = x.practitioner_id AND a.removed_at IS NULL AND NOT a.hidden
					AND a.practice_kind = ANY (${[...SCHEDULE_PRACTICE_KINDS]}::text[])
					AND (x.site_id IS NULL OR a.site_id = x.site_id)
				ORDER BY a.is_primary DESC, a.id LIMIT 1) AS "regionCode"
		FROM directory.practitioner_absences x
		JOIN directory.practitioners p ON p.id = x.practitioner_id
		WHERE x.displayed_phase <> 'ended'
		ORDER BY x.id
	`;
	const changed = rows.flatMap((row) => {
		const timeZone = scheduleTimeZone(row.country, row.regionCode);
		const phase = absencePhase(row, instantToLocalDate(nowMs, timeZone).toString());
		return phase === row.displayedPhase ? [] : [{ ...row, phase }];
	});
	const tags = [...new Set(changed.map((row) => cacheTags.schedule(row.practitionerId)))];
	const revalidated = tags.length > 0 ? await revalidate(tags) : 0;
	if (revalidated === tags.length) {
		for (const { id, startsOn, endsOn, phase } of changed) {
			// Unless its owner moved the dates meanwhile: their edit recorded the phase itself.
			await sql`
				UPDATE directory.practitioner_absences SET displayed_phase = ${phase}
				WHERE id = ${id} AND starts_on = ${startsOn}::date AND ends_on = ${endsOn}::date
			`;
		}
	}
	const last = new Date(nowMs - ABSENCE_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
	const deleted = await sql`
		DELETE FROM directory.practitioner_absences WHERE ends_on < ${last}::date
	`;
	return { changed: changed.length, revalidated, deleted: deleted.count };
}

type HoursRow = {
	practitionerId: number;
	siteId: number;
	displayedOn: string | null;
	country: string;
	regionCode: string | null;
};

/**
 * Expires the cached pages that print a place's hours by date when the civil day changes there,
 * so "today" moves on at midnight without a visit. What the pages were last told is kept on the
 * hours (`displayed_on`), written once the app took every tag, as for absences.
 *
 * Then deletes the dated exceptions whose day is {@link ABSENCE_RETENTION_DAYS} days old.
 */
export async function refreshDatedHours(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number>,
) {
	const sql = db.$client;
	const rows = await sql<HoursRow[]>`
		SELECT DISTINCT ON (h.practitioner_id, h.site_id) h.practitioner_id AS "practitionerId",
			h.site_id AS "siteId", h.displayed_on::text AS "displayedOn", p.country,
			pl.department_code AS "regionCode"
		FROM ${shownPlaces(sql)}
		JOIN directory.practitioner_opening_hours h
			ON h.practitioner_id = p.id AND h.site_id = a.site_id
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		ORDER BY h.practitioner_id, h.site_id
	`;
	const changed = rows.flatMap((row) => {
		const today = instantToLocalDate(nowMs, scheduleTimeZone(row.country, row.regionCode));
		const day = today.toString();
		return row.displayedOn === day ? [] : [{ ...row, day }];
	});
	const tags = [...new Set(changed.map((row) => cacheTags.schedule(row.practitionerId)))];
	const revalidated = tags.length > 0 ? await revalidate(tags) : 0;
	if (revalidated === tags.length) {
		for (const { practitionerId, siteId, day } of changed) {
			await sql`
				UPDATE directory.practitioner_opening_hours SET displayed_on = ${day}::date
				WHERE practitioner_id = ${practitionerId} AND site_id = ${siteId}
			`;
		}
	}
	const last = new Date(nowMs - ABSENCE_RETENTION_DAYS * 86_400_000).toISOString().slice(0, 10);
	const deleted = await sql`
		DELETE FROM directory.practitioner_hours_exceptions WHERE day < ${last}::date
	`;
	return { changed: changed.length, revalidated, deleted: deleted.count };
}

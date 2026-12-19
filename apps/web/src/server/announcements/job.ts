import { type AnnouncementPhase, announcementPhase } from "@apercura/core/announcements";
import type { Database } from "@apercura/db";
import { cacheTags } from "../cache-tags";
import { announcementToday, regionColumn } from "./read";

/**
 * Announcements are deleted this long after their last day, as the absences: nothing shows them
 * any more, and a report about one can still be checked meanwhile.
 */
export const ANNOUNCEMENT_RETENTION_DAYS = 90;

type AnnouncementRow = {
	id: number;
	practitionerId: number;
	startsOn: string;
	endsOn: string;
	displayedPhase: AnnouncementPhase;
	country: string;
	regionCode: string | null;
};

/**
 * Expires the cached pages of the practitioners whose announcement starts or ended with the civil
 * day of their place, so it shows and goes on time without a visit. What the pages were last told
 * is kept on the row (`displayed_phase`) and written only once the app took every tag: a second
 * run does nothing, and a run that could not reach the app is made again by the next. Runs whatever
 * FEATURE_ANNOUNCEMENTS says, so switching it off never leaves a notice behind.
 *
 * Then deletes the announcements whose last day is {@link ANNOUNCEMENT_RETENTION_DAYS} days old.
 */
export async function refreshAnnouncements(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number>,
) {
	const sql = db.$client;
	const rows = await sql<AnnouncementRow[]>`
		SELECT x.id, x.practitioner_id AS "practitionerId", x.starts_on::text AS "startsOn",
			x.ends_on::text AS "endsOn", x.displayed_phase AS "displayedPhase", p.country,
			${regionColumn(sql)} AS "regionCode"
		FROM directory.practitioner_announcements x
		JOIN directory.practitioners p ON p.id = x.practitioner_id
		WHERE x.displayed_phase <> 'ended'
		ORDER BY x.id
	`;
	const changed = rows.flatMap((row) => {
		const phase = announcementPhase(row, announcementToday(row.country, row.regionCode, nowMs));
		return phase === row.displayedPhase ? [] : [{ ...row, phase }];
	});
	const tags = [...new Set(changed.map((row) => cacheTags.announcements(row.practitionerId)))];
	const revalidated = tags.length > 0 ? await revalidate(tags) : 0;
	if (revalidated === tags.length) {
		for (const { id, startsOn, endsOn, phase } of changed) {
			// Unless its owner moved the dates meanwhile: their edit recorded the phase itself.
			await sql`
				UPDATE directory.practitioner_announcements SET displayed_phase = ${phase}
				WHERE id = ${id} AND starts_on = ${startsOn}::date AND ends_on = ${endsOn}::date
			`;
		}
	}
	const last = new Date(nowMs - ANNOUNCEMENT_RETENTION_DAYS * 86_400_000)
		.toISOString()
		.slice(0, 10);
	const deleted = await sql`
		DELETE FROM directory.practitioner_announcements WHERE ends_on < ${last}::date
	`;
	return { changed: changed.length, revalidated, deleted: deleted.count };
}

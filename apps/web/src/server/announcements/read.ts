import {
	type AnnouncementKind,
	announcementPhase,
	orderAnnouncements,
} from "@apercura/core/announcements";
import { instantToLocalDate } from "@apercura/core/time";
import type { Sql } from "@apercura/db";
import { scheduleTimeZone } from "../schedule/time-zone";

/*
 * The announcements the public pages print on a civil day: one reader for the practitioner page
 * and the practice site, so neither can disagree about the day one starts or ends.
 */

export type ShownAnnouncement = {
	id: number;
	kind: AnnouncementKind;
	title: string;
	body: string;
	startsOn: string;
	endsOn: string;
	pinned: boolean;
};

export type PractitionerAnnouncements = {
	/** Shown today, pinned first, then the most recent first day. */
	shown: ShownAnnouncement[];
	/**
	 * One is shown or still to come: what the pages print changes with the day, so whoever caches
	 * this lives no longer than an hour and takes the `announcements` tag the job sends.
	 */
	changesWithDay: boolean;
};

/**
 * The region of the place a practitioner's days are read in, the first one their page shows, as a
 * column of a query over `directory.practitioners p`.
 */
export const regionColumn = (sql: Sql) => sql`
	(SELECT pl.department_code FROM directory.activities a
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		WHERE a.practitioner_id = p.id AND a.removed_at IS NULL AND NOT a.hidden
		ORDER BY a.is_primary DESC, a.id LIMIT 1)
`;

/** Today in a practitioner's time zone. */
export const announcementToday = (country: string, regionCode: string | null, nowMs: number) =>
	instantToLocalDate(nowMs, scheduleTimeZone(country, regionCode)).toString();

type Row = {
	country: string;
	regionCode: string | null;
	announcements: ShownAnnouncement[];
};

/**
 * What the public pages may print of a practitioner's announcements: claimed, owned, published
 * and not withheld pages only; nothing (null) for any other.
 */
export async function readAnnouncements(
	sql: Sql,
	practitionerId: number,
	nowMs: number,
): Promise<PractitionerAnnouncements | null> {
	// A civil day is over at the latest half a day after it is in UTC: one day of margin.
	const ended = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
	const [row] = await sql<Row[]>`
		SELECT p.country, ${regionColumn(sql)} AS "regionCode",
			coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind,
					'title', x.title, 'body', x.body, 'startsOn', x.starts_on, 'endsOn', x.ends_on,
					'pinned', x.pinned) ORDER BY x.starts_on, x.id)
				FROM directory.practitioner_announcements x
				WHERE x.practitioner_id = p.id AND x.ends_on >= ${ended}::date), '[]'::jsonb)
				AS announcements
		FROM directory.practitioners p
		JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
			AND pr.published_at IS NOT NULL
		WHERE p.id = ${practitionerId} AND p.claim_status = 'claimed' AND p.owner_org_id IS NOT NULL
			AND p.status = 'active' AND p.withheld_at IS NULL
	`;
	if (!row) return null;
	return announcementsOn(row.announcements, announcementToday(row.country, row.regionCode, nowMs));
}

/** Those of `announcements` a page prints on `today`, in order, and whether that changes later. */
export function announcementsOn(
	announcements: readonly ShownAnnouncement[],
	today: string,
): PractitionerAnnouncements {
	const phases = announcements.map((item) => ({ item, phase: announcementPhase(item, today) }));
	return {
		shown: orderAnnouncements(
			phases.filter(({ phase }) => phase === "shown").map(({ item }) => item),
		),
		changesWithDay: phases.some(({ phase }) => phase !== "ended"),
	};
}

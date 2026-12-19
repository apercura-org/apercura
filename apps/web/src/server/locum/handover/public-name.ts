import type { Sql } from "@apercura/db";
import { locumEnabled } from "../config";

/*
 * Who replaces, as patients read it: on the practitioner's page and before they book. Read from the
 * engagement every time, and only while it stands, the locum consents and their profile exists.
 */

/** The replacement printed with an absence. */
export interface ShownReplacement {
	name: string;
	/** Profession code a student without a page is studying for, else null. */
	student: string | null;
	/** The locum's own page, whose cache tag the reader takes; null for a student. */
	practitionerId: number | null;
	/** Its slug while the page is online, else null: the name is then printed without a link. */
	slug: string | null;
	/** First and last replaced days within the absence. */
	startsOn: string;
	endsOn: string;
	/** Every day between the two is replaced. */
	everyDay: boolean;
	/** The replaced days themselves, in order. */
	dates: string[];
}

/** The engagement `e` of an absence `x` may be named, by the locum whose profile is `f`. */
const namedEngagement = (sql: Sql) => sql`
	locum.engagements e
	JOIN locum.profiles f ON f.id = e.profile_id AND e.status <> 'cancelled'
		AND e.name_consent_at IS NOT NULL
`;

/**
 * The profession a locum without a page is studying for. Null once they hold a page of it: their
 * profile follows at its next save, what patients read does not wait.
 */
const studentOf = (sql: Sql) => sql`
	CASE WHEN f.via = 'student_licence' AND NOT EXISTS (
		SELECT 1 FROM directory.claims c JOIN directory.practitioners cp ON cp.id = c.practitioner_id
		WHERE c.user_id = f.user_id AND c.status = 'verified' AND cp.profession_code = e.profession_code
	) THEN e.profession_code END
`;

/** Its whole days within the absence `x`: a half-day is worked by the practitioner too. */
const replacedDay = (sql: Sql) => sql`
	d.engagement_id = e.id AND d.part = 'full' AND d.date BETWEEN x.starts_on AND x.ends_on
`;

/** A jsonb {@link ShownReplacement} or null, for the alias `x` of an absence. */
export const replacementOfAbsence = (sql: Sql) =>
	locumEnabled()
		? sql`(
			SELECT jsonb_build_object('name', e.locum_name, 'student', ${studentOf(sql)},
				'practitionerId', lp.id,
				'slug', CASE WHEN lp.status = 'active' AND lp.withheld_at IS NULL THEN lp.slug END,
				'startsOn', days.first, 'endsOn', days.last,
				'everyDay', days.last - days.first + 1 = days.count, 'dates', to_jsonb(days.dates))
			FROM ${namedEngagement(sql)}
			LEFT JOIN directory.practitioners lp ON lp.id = f.practitioner_id
			CROSS JOIN LATERAL (
				SELECT min(d.date) AS first, max(d.date) AS last, count(*) AS count,
					array_agg(d.date::text ORDER BY d.date) AS dates
				FROM locum.engagement_days d WHERE ${replacedDay(sql)}
			) days
			WHERE e.id = x.engagement_id AND days.count > 0
		)`
		: sql`NULL::jsonb`;

/** The days on which someone else receives the patients at a place, for online booking. */
interface ReplacedDays {
	name: string;
	/** Profession code a student is studying for, else null. */
	student: string | null;
	/** Civil dates at the place, sorted. */
	dates: string[];
}

/**
 * The published replacements of a practitioner from yesterday on (a day may not be over yet at the
 * place), by place: `siteId` null for every place.
 */
export async function replacedDaysOf(
	sql: Sql,
	practitionerId: number,
	nowMs: number,
): Promise<(ReplacedDays & { siteId: number | null })[]> {
	if (!locumEnabled()) return [];
	const from = new Date(nowMs - 86_400_000).toISOString().slice(0, 10);
	const rows = await sql<(ReplacedDays & { siteId: number | null })[]>`
		SELECT x.site_id AS "siteId", e.locum_name AS name,
			${studentOf(sql)} AS student,
			array_agg(d.date::text ORDER BY d.date) AS dates
		FROM directory.practitioner_absences x
		JOIN ${namedEngagement(sql)} ON e.id = x.engagement_id
		JOIN locum.engagement_days d ON ${replacedDay(sql)}
		WHERE x.practitioner_id = ${practitionerId} AND d.date >= ${from}::date
		GROUP BY x.site_id, e.id, f.id
		ORDER BY min(d.date)
	`;
	return [...rows];
}

/** Those of one place, as its patients are told of them. */
export const replacementsAt = (
	days: readonly (ReplacedDays & { siteId: number | null })[],
	siteId: number,
): ReplacedDays[] =>
	days
		.filter((item) => item.siteId === null || item.siteId === siteId)
		.map(({ name, student, dates }) => ({ name, student, dates }));

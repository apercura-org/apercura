import "server-only";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import type { Database } from "@apercura/db";
import { type SQL, sql } from "drizzle-orm";
import { bookingEnabled } from "../booking/config";
import { at } from "../booking/sql-time";
import { todaySql } from "../locum/clock";
import { locumEnabled } from "../locum/config";
import { offered as missionOffered } from "../locum/search";
import { openingsEnabled } from "../openings/config";
import { offered as openingOffered } from "../openings/openings";
import { practiceSitesEnabled } from "../practice-site/config";
import { structuresEnabled } from "../structures/config";
import { type IsoWeek, lastWeeks } from "./iso-weeks";

/*
 * What the platform's administrators read of its use: how many of each thing there are, and how
 * many came in each of the last weeks. Counts only, never a name or a place, not even for one.
 * They count the rows that still exist. A module that is switched off has no figure at all.
 */

export const FIGURE_WEEKS = 12;

/** What stands at this moment, in the order it is shown. */
export const CURRENT_FIGURES = [
	"accounts",
	"pages",
	"claimsInReview",
	"structures",
	"agendas",
	"sites",
	"locums",
	"missions",
	"replacements",
	"openings",
] as const;
export type CurrentFigure = (typeof CURRENT_FIGURES)[number];

/** What happened in a week, in the order it is shown. */
export const WEEKLY_FIGURES = [
	"accounts",
	"claims",
	"missions",
	"replacements",
	"openings",
	"appointments",
] as const;
export type WeeklyFigure = (typeof WEEKLY_FIGURES)[number];

export interface PlatformFigures {
	/** The figures of the modules switched on, and no other key. */
	current: Partial<Record<CurrentFigure, number>>;
	/** What the weeks count, in the order it is shown. */
	columns: WeeklyFigure[];
	/** The latest week first: the first one is not over. */
	weeks: (IsoWeek & { counts: Partial<Record<WeeklyFigure, number>> })[];
}

/** One table, read once for all its figures. */
interface Source {
	/** The table with its joins and its `where`. */
	from: SQL;
	/** The condition each standing figure counts the rows of. */
	current?: Partial<Record<CurrentFigure, SQL>>;
	/** The column that holds the real moment of the event; null when it has not happened. */
	weekly?: { figure: WeeklyFigure; moment: SQL };
}

/**
 * All the rows of a table as `m`, and as `o` those a reader is offered now: what the search itself
 * checks (the practice's page, its claim, the place). Joined, not a filter of the count, so that
 * only the open rows are looked up in the directory's tables, which are large.
 */
const shown = (table: SQL, offered: SQL): SQL => sql`${table} m left join (
	select m.id from ${table} m join directory.practitioners p on p.id = m.practitioner_id
	where ${offered}
) o on o.id = m.id`;

function sources(nowMs: number, since: number): Source[] {
	const always: Source[] = [
		{
			from: sql`directory."user" u where u.email_verified`,
			current: { accounts: sql`true` },
			weekly: { figure: "accounts", moment: sql`u.created_at` },
		},
		{
			from: sql`directory.claims c join directory.practitioners p on p.id = c.practitioner_id`,
			current: {
				pages: sql`c.status = 'verified' and p.id_scheme <> ${FR_FINESS_SCHEME}`,
				claimsInReview: sql`c.status = 'in_review'`,
				...(structuresEnabled() && {
					structures: sql`c.status = 'verified' and p.id_scheme = ${FR_FINESS_SCHEME}`,
				}),
			},
			// Kept when the claim is lost to another one later: it was approved that week.
			weekly: { figure: "claims", moment: sql`c.verified_at` },
		},
	];
	const booking: Source[] = [
		{
			from: sql`(select distinct organization_id from care.calendars where status = 'open') c`,
			current: { agendas: sql`true` },
		},
		{
			// No index holds the moment of the booking. An online booking starts after it was taken, so
			// the condition on the start leaves nothing out and lets an index on it skip the past.
			from: sql`care.appointments a
				where a.starts_at >= ${at(since)} and a.kind = 'appointment' and a.source = 'online'`,
			weekly: { figure: "appointments", moment: sql`a.booked_at` },
		},
	];
	const sites: Source[] = [
		{
			from: sql`directory.practice_sites s where s.published_at is not null`,
			current: { sites: sql`true` },
		},
	];
	const locum: Source[] = [
		{
			from: sql`locum.profiles f where f.active`,
			current: { locums: sql`true` },
		},
		{
			from: shown(sql`locum.missions`, missionOffered(nowMs)),
			current: { missions: sql`o.id is not null` },
			weekly: { figure: "missions", moment: sql`m.published_at` },
		},
		{
			from: sql`locum.engagements e`,
			current: {
				replacements: sql`e.status = 'confirmed'
					and e.ends_on >= ${todaySql(sql.raw("e.time_zone"), nowMs)}`,
			},
			// The row is written by the agreement itself, whichever side says yes last.
			weekly: { figure: "replacements", moment: sql`e.created_at` },
		},
	];
	const openings: Source[] = [
		{
			from: shown(sql`locum.openings`, openingOffered(nowMs)),
			current: { openings: sql`o.id is not null` },
			weekly: { figure: "openings", moment: sql`m.published_at` },
		},
	];
	return [
		...always,
		...(bookingEnabled() ? booking : []),
		...(practiceSitesEnabled() ? sites : []),
		...(locumEnabled() ? locum : []),
		...(openingsEnabled() ? openings : []),
	];
}

/**
 * Reads a table once: its rows grouped by the week of their event (1 for the first of `edges`;
 * 0, one more than the weeks or null outside of them), with the standing figures beside.
 */
async function read(db: Pick<Database, "execute">, source: Source, edges: readonly number[]) {
	const bounds = sql.join(edges.map(at), sql`, `);
	const week = source.weekly
		? sql`width_bucket(${source.weekly.moment}, array[${bounds}])`
		: sql`null::integer`;
	const current = Object.entries(source.current ?? {});
	const standing = current.map(
		([figure, condition]) =>
			sql`, (count(*) filter (where ${condition}))::integer as ${sql.identifier(figure)}`,
	);
	const rows = await db.execute<{ week: number | null; events: number } & Record<string, number>>(
		sql`select ${week} as week, count(*)::integer as events${sql.join(standing)} from ${source.from} group by 1`,
	);
	return {
		current: Object.fromEntries(
			current.map(([figure]) => [figure, rows.reduce((sum, row) => sum + (row[figure] ?? 0), 0)]),
		),
		events: (index: number) => rows.find((row) => row.week === index + 1)?.events ?? 0,
	};
}

export async function platformFigures(
	db: Pick<Database, "execute">,
	nowMs: number,
): Promise<PlatformFigures> {
	const { weeks, edges } = lastWeeks(nowMs, FIGURE_WEEKS, "Europe/Paris");
	const tables = await Promise.all(
		sources(nowMs, edges[0] ?? nowMs).map(async (source) => ({
			figure: source.weekly?.figure,
			...(await read(db, source, edges)),
		})),
	);
	return {
		current: Object.assign({}, ...tables.map((table) => table.current)),
		columns: WEEKLY_FIGURES.filter((figure) => tables.some((table) => table.figure === figure)),
		weeks: weeks
			.map((week, index) => ({
				...week,
				counts: Object.fromEntries(
					tables.flatMap(({ figure, events }) => (figure ? [[figure, events(index)]] : [])),
				),
			}))
			.reverse(),
	};
}

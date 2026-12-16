import "server-only";
import { type StatedCount, statedCount } from "@apercura/core/territories";
import type { Database } from "@apercura/db";
import { type SQL, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import { locumEnabled } from "~/server/locum/config";
import { offered as missionOffered } from "~/server/locum/search";
import { openingsEnabled } from "~/server/openings/config";
import { offered as openingOffered } from "~/server/openings/openings";
import { type IsoWeek, lastWeeks } from "~/server/stats/iso-weeks";
import { oneOf, territoryArea } from "./area";
import { TERRITORY_SETTINGS } from "./config";

/*
 * What a territory reads of its area: counts only, and "fewer than 5" where one to four would be
 * people someone could name (a page is a person's, a replacement says who is away). The openings
 * are counted exactly: only those that everyone can read one by one are.
 */

type TerritoryFigure = "openings" | "missions" | "claimed";
type Counts = Partial<Record<TerritoryFigure, StatedCount>>;

export interface TerritoryFigures {
	/** The figures of the modules switched on, and the claimed pages, in the order shown. */
	columns: TerritoryFigure[];
	/** What stands at this moment. */
	current: Counts;
	/** What each week brought, the latest one first: that one is not over. */
	weeks: (IsoWeek & { counts: Counts })[];
}

interface Source {
	figure: TerritoryFigure;
	/** The area's rows, one per thing counted. */
	from: SQL;
	standing: SQL;
	moment: SQL;
	/** Whether a small count is printed as it is. */
	exact: boolean;
}

export async function territoryFigures(
	db: Database,
	territoryId: string,
	nowMs: number,
): Promise<TerritoryFigures> {
	const area = await territoryArea(db, territoryId);
	const { weeks, edges } = lastWeeks(nowMs, TERRITORY_SETTINGS.weeks, "Europe/Paris");
	const posted = (table: SQL) => sql`${table} m
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.sites s on s.id = m.site_id and ${oneOf(sql`s.place_id`, area)}`;
	const sources: Source[] = [
		...(openingsEnabled()
			? [
					{
						figure: "openings" as const,
						from: sql`${posted(sql`locum.openings`)} where m.is_public`,
						standing: openingOffered(nowMs),
						moment: sql`m.published_at`,
						exact: true,
					},
				]
			: []),
		...(locumEnabled()
			? [
					{
						figure: "missions" as const,
						from: posted(sql`locum.missions`),
						standing: missionOffered(nowMs),
						moment: sql`m.published_at`,
						exact: false,
					},
				]
			: []),
		{
			figure: "claimed",
			// A page with two places in the area is one page.
			from: sql`directory.claims c where exists (
				select 1 from directory.activities a join directory.sites s on s.id = a.site_id
				where a.practitioner_id = c.practitioner_id and a.removed_at is null and not a.hidden
					and s.removed_at is null and ${oneOf(sql`s.place_id`, area)}
			)`,
			standing: sql`c.status = 'verified'`,
			moment: sql`c.verified_at`,
			exact: false,
		},
	];
	const bounds = sql.join(edges.map(at), sql`, `);
	const read = await Promise.all(
		sources.map(async ({ figure, from, standing, moment, exact }) => {
			const rows = await db.execute<{ week: number | null; events: number; standing: number }>(sql`
				select width_bucket(${moment}, array[${bounds}]) as week, count(*)::integer as events,
					(count(*) filter (where ${standing}))::integer as standing
				from ${from} group by 1
			`);
			const stated = (count: number) => (exact ? count : statedCount(count));
			return {
				figure,
				current: stated([...rows].reduce((sum, row) => sum + row.standing, 0)),
				week: (index: number) =>
					stated([...rows].find((row) => row.week === index + 1)?.events ?? 0),
			};
		}),
	);
	return {
		columns: read.map(({ figure }) => figure),
		current: Object.fromEntries(read.map(({ figure, current }) => [figure, current])),
		weeks: weeks
			.map((week, index) => ({
				...week,
				counts: Object.fromEntries(
					read.map(({ figure, week: counted }) => [figure, counted(index)]),
				),
			}))
			.reverse(),
	};
}

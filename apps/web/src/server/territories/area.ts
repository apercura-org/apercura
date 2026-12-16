import "server-only";
import { type SQL, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";

/*
 * The places a territory covers. Its rows hold what an administrator chose; everything inside
 * comes from the directory's places each time, through their own columns: a commune that merged
 * into another follows it, and a town's department (overseas ones have three digits) is the one the
 * source gives, never the first characters of its code.
 */

/**
 * The ids of a territory's places: those chosen, what they merged into, a department's communes and
 * arrondissements, and a city's arrondissements (Paris, Lyon, Marseille), where its practices are.
 */
const areaOf = (territoryId: string): SQL => sql`
	with recursive chosen as (
		select p.id, p.kind, p.country, p.code, p.successor_id
		from directory.territory_places t join directory.places p on p.id = t.place_id
		where t.territory_id = ${territoryId}::uuid
		union
		select p.id, p.kind, p.country, p.code, p.successor_id
		from chosen c join directory.places p on p.id = c.successor_id
	)
	select id from chosen
	union
	select p.id from chosen c
	join directory.places p on p.country = c.country and p.department_code = c.code
		and p.kind in ('commune', 'arrondissement')
	where c.kind = 'department'
	union
	select p.id from chosen c
	join directory.places p on p.parent_id = c.id and p.kind = 'arrondissement'
	where c.kind = 'commune'
`;

/** Every place of a territory, by id: at most a few thousand, read through indexes. */
export async function territoryArea(db: Executor, territoryId: string): Promise<number[]> {
	const rows = await db.execute<{ id: number }>(sql`${areaOf(territoryId)} order by id`);
	return [...rows].map((row) => row.id);
}

/** The condition that a column holds one of these ids (given as one array, not one value each). */
export const oneOf = (column: SQL, ids: readonly number[]): SQL =>
	sql`${column} = any (${`{${ids.join(",")}}`}::integer[])`;

import "server-only";
import { EDITION_PATTERN, OPEN_DATA_FILES, type OpenDataFile } from "@apercura/core/open-data";
import { sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { EXCLUDED_DIGEST } from "./excluded";

export type OpenDataEdition = {
	edition: string;
	rowCount: number;
	/** Day of the register's file (YYYY-MM-DD). */
	sourceDate: string;
	/** Day of publication in France (YYYY-MM-DD). */
	publishedOn: string;
	files: OpenDataFile[];
};

/** Published, and nobody objected since: the only files anyone may download. */
const OFFERED = sql`country = 'FR' and status = 'published'
	and excluded = ${sql.raw(EXCLUDED_DIGEST)}`;

/** The edition offered for download; null before the first one, or while it is written again. */
export async function publishedEdition(db: Executor): Promise<OpenDataEdition | null> {
	const [row] = await db.execute<OpenDataEdition>(sql`
		select edition, row_count as "rowCount", source_date::text as "sourceDate",
			to_char(published_at at time zone 'Europe/Paris', 'YYYY-MM-DD') as "publishedOn", files
		from directory.open_data_editions
		where ${OFFERED}
		order by edition desc limit 1
	`);
	return row ?? null;
}

/** A file of an edition offered for download, from the names in its address; null for any other. */
export async function publishedFile(
	db: Executor,
	address: { country: string; edition: string; file: string },
): Promise<OpenDataFile | null> {
	if (
		address.country !== "fr" ||
		!EDITION_PATTERN.test(address.edition) ||
		!Object.hasOwn(OPEN_DATA_FILES, address.file)
	) {
		return null;
	}
	const [row] = await db.execute<{ files: OpenDataFile[] }>(sql`
		select files from directory.open_data_editions
		where ${OFFERED} and edition = ${address.edition}
	`);
	return row?.files.find((file) => file.name === address.file) ?? null;
}

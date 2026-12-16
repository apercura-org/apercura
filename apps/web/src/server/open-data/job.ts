import "server-only";
import { createHash } from "node:crypto";
import {
	creditedSources,
	editionOf,
	OPEN_DATA_FILE_NAMES,
	OPEN_DATA_FILES,
	type OpenDataFile,
	type OpenDataFileName,
	openDataPackage,
	publishedFields,
} from "@apercura/core/open-data";
import type { Database } from "@apercura/db";
import { openDataEditions } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import { siteOrigin } from "~/lib/site-url";
import { at } from "~/server/booking/sql-time";
import type { StorageDriver } from "~/server/storage";
import { OPEN_DATA_LIMITS, openDataEnabled, openDataKey } from "./config";
import { EXCLUDED_DIGEST } from "./excluded";
import { establishmentsCsv, establishmentsGeoJson } from "./rows";

/*
 * The monthly edition of the open data files. The files are written first, under the edition's own
 * addresses; the row turns `published` last, and readers go through the row: a run that fails or
 * is interrupted is never seen, and the previous edition stays the one offered.
 */

const COUNTRY = "FR";

async function deleteFiles(storage: StorageDriver, edition: string) {
	for (const file of OPEN_DATA_FILE_NAMES) await storage.delete(openDataKey(edition, file));
}

/** Stores a file as it is produced, and measures it on the way. */
async function storeFile(
	storage: StorageDriver,
	edition: string,
	name: OpenDataFileName,
	chunks: AsyncIterable<Uint8Array>,
): Promise<OpenDataFile> {
	const hash = createHash("sha256");
	let bytes = 0;
	async function* measured() {
		for await (const chunk of chunks) {
			hash.update(chunk);
			bytes += chunk.byteLength;
			yield chunk;
		}
	}
	const mediaType = OPEN_DATA_FILES[name];
	await storage.putStream(openDataKey(edition, name), measured(), mediaType);
	return { name, mediaType, bytes, sha256: hash.digest("hex") };
}

type ImportRun = {
	finished_on: string;
	files: Record<string, { lastModified?: string | null } | null> | null;
};

/** The last import of the directory, which dates the sources; null before the first one. */
async function lastImport(db: Database): Promise<ImportRun | null> {
	const [run] = await db.execute<ImportRun>(sql`
		select to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD') as finished_on, files
		from directory.etl_runs
		where source = ${COUNTRY.toLowerCase()} and status = 'succeeded' and finished_at is not null
		order by id desc limit 1
	`);
	return run ?? null;
}

/** The day a source's file was published, as its server dated it. */
function fileDate(run: ImportRun, file: string | null): string | null {
	const header = file ? run.files?.[file]?.lastModified : null;
	const date = header ? new Date(header) : null;
	return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

/**
 * Takes the month's edition when it has to be made: not published yet, and not tried within the
 * last hours, so that a storage out of order is not asked at every tick.
 */
async function claimEdition(db: Database, edition: string, nowMs: number): Promise<number | null> {
	const [claimed] = await db.execute<{ id: number }>(sql`
		insert into directory.open_data_editions as e (country, edition, status, started_at)
		values (${COUNTRY}, ${edition}, 'building', ${at(nowMs)})
		on conflict (country, edition) do update
		set status = 'building', started_at = excluded.started_at
		where e.status <> 'published'
			and e.started_at <= ${at(nowMs)} - make_interval(hours => ${OPEN_DATA_LIMITS.retryHours})
		returning id
	`);
	return claimed?.id ?? null;
}

async function buildEdition(
	db: Database,
	storage: StorageDriver,
	input: { edition: string; run: ImportRun; nowMs: number; batch: number },
) {
	const { edition, run, nowMs, batch } = input;
	const fields = publishedFields();
	const origin = siteOrigin();
	// The licence asks for the date of the data: the file's, else the day it was read.
	const sourceDate = fileDate(run, "finess") ?? run.finished_on;
	const options = { origin, sourceDate, batch };
	let rows = 0;
	const { excluded, files } = await db.$client.begin(
		"isolation level repeatable read read only",
		async (tx) => {
			const [digest] = await tx.unsafe<{ excluded: string }[]>(
				`SELECT ${EXCLUDED_DIGEST} AS excluded`,
			);
			if (!digest) throw new Error("Open data: no digest of the excluded establishments");
			const csv = establishmentsCsv(tx, fields, options, (count) => {
				rows += count;
			});
			const geojson = establishmentsGeoJson(tx, fields, options);
			return {
				excluded: digest.excluded,
				files: [
					await storeFile(storage, edition, "establishments.csv", csv),
					await storeFile(storage, edition, "establishments.geojson", geojson),
				],
			};
		},
	);
	// An empty file would replace a good one: the import, or this query, has gone wrong.
	if (rows === 0) throw new Error("Open data: no establishment to publish");
	const description = openDataPackage({
		edition,
		createdAt: new Date(nowMs),
		homepage: `${origin}/fr/donnees-ouvertes`,
		rows,
		fields,
		files,
		sources: creditedSources(COUNTRY, fields).map((source) => ({
			...source,
			date: fileDate(run, source.runFile),
		})),
	});
	async function* described() {
		yield new TextEncoder().encode(`${JSON.stringify(description, null, "\t")}\n`);
	}
	files.push(await storeFile(storage, edition, "datapackage.json", described()));
	return { rows, sourceDate, excluded, files };
}

/**
 * Deletes the editions that may no longer be downloaded: the one somebody objected to since it was
 * written, those a newer one replaces, and what an earlier month's failed run left. The files go
 * first: a deletion that fails is tried again at the next run.
 */
async function deleteOutdated(db: Database, storage: StorageDriver, edition: string) {
	const outdated = await db.execute<{ id: number; edition: string }>(sql`
		select e.id, e.edition from directory.open_data_editions e
		where e.country = ${COUNTRY} and (
			(e.status = 'published' and e.excluded <> ${sql.raw(EXCLUDED_DIGEST)})
			or (e.status <> 'published' and e.edition < ${edition})
			or exists (
				select 1 from directory.open_data_editions k
				where k.country = e.country and k.status = 'published' and k.edition > e.edition
			)
		)
		order by e.edition
	`);
	for (const row of outdated) {
		await deleteFiles(storage, row.edition);
		await db.delete(openDataEditions).where(eq(openDataEditions.id, row.id));
	}
	return outdated.length;
}

/**
 * The `open-data` job: withdraws the edition somebody objected to, writes the month's one when
 * there is none, once the directory has been imported, then deletes the one it replaces. A failure
 * is recorded, its files deleted, and the error thrown so that it is reported.
 */
export async function runOpenData(
	db: Database,
	storage: StorageDriver | null,
	nowMs: number,
	batch: number = OPEN_DATA_LIMITS.batch,
) {
	if (!openDataEnabled() || !storage) return null;
	const edition = editionOf(nowMs);
	const withdrawn = await deleteOutdated(db, storage, edition);
	const run = await lastImport(db);
	const id = run ? await claimEdition(db, edition, nowMs) : null;
	let published: string | null = null;
	if (run && id !== null) {
		try {
			const built = await buildEdition(db, storage, { edition, run, nowMs, batch });
			await db
				.update(openDataEditions)
				.set({
					status: "published",
					rowCount: built.rows,
					sourceDate: built.sourceDate,
					files: built.files,
					excluded: built.excluded,
					publishedAt: new Date(nowMs),
				})
				.where(eq(openDataEditions.id, id));
			published = edition;
		} catch (error) {
			await db
				.update(openDataEditions)
				.set({ status: "failed" })
				.where(eq(openDataEditions.id, id));
			await deleteFiles(storage, edition).catch(() => undefined);
			throw error;
		}
	}
	const replaced = published ? await deleteOutdated(db, storage, edition) : 0;
	return { published, deleted: withdrawn + replaced };
}

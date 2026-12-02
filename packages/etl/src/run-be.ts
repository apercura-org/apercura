/**
 * `etl:be`: monthly import of Belgium's places of care into the shared directory,
 * `country = 'BE'`, from the open lists of two of its regions: Flanders' care facilities
 * recognised by the Department of Care (Digitaal Vlaanderen's OGC API, Modellicentie voor gratis
 * hergebruik, "Bron: VAZG") and Wallonia's establishments for older people (AViQ, the Public
 * Service of Wallonia's download, CC BY 4.0), and from INAMI/RIZIV's national list of the
 * maisons médicales paid by the forfait (a workbook on INAMI's site, "libres de droit …
 * moyennant mention de la source"), whose centres are matched against the regional lists' places
 * (`sources/be/match.ts`).
 *
 * download each list (checksummed, retried) -> unchanged files end the run (exit 0, a cheap
 * no-op) -> guards per list (quarantine, record and row floors, changes since the last
 * success) -> places (once: GeoNames' provinces, municipalities, localities and postcodes) ->
 * placing (each site in its municipality, at the point its list gives) -> one merge transaction
 * (sites, places of care, activities, absences, suppressions, derived fields, read models, ANALYZE
 * points as in #90) -> circuit breakers on Belgium's own pages -> COMMIT -> drain the outbox.
 *
 * A list that cannot be downloaded or read is left out of the run and keeps its rows: the run
 * imports the others, says so in `stats.sourceErrors`, and the command exits with code 3, as in
 * the other markets. The Walloon list's names of directors and representatives are never read
 * (`sources/be/wallonia.ts`).
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BE_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { BeOptions } from "./config";
import {
	checkBePlaces,
	checkBeSource,
	checkBreakers,
	checkOrphans,
	type GuardCheck,
	verdict,
} from "./guards";
import { acquireImportLock, connect, type Sql } from "./lib/db";
import { downloadFile, inspectLocalFile, type SourceFile } from "./lib/files";
import {
	analyzeTables,
	applySuppressions,
	DERIVED_TABLES,
	enqueueSiteTags,
	MERGED_TABLES,
	orphanedPages,
	READ_MODEL_TABLES,
	recomputeDerived,
	refreshReadModels,
	syncTaxonomy,
	unpublishedExamples,
} from "./merge";
import {
	buildBeBatch,
	markBeMerged,
	markBeMissing,
	mergeBeActivities,
	mergeBePractitioners,
	mergeBeSites,
	stageBe,
} from "./merge-be";
import { drainOutbox } from "./outbox";
import type { Logger, RunOutcome, RunStatus } from "./run-fr";
import { StepTimer, startMemorySampler } from "./run-fr";
import { parseFlanders } from "./sources/be/flanders";
import { parseInami } from "./sources/be/inami";
import type { BeKnownPlace } from "./sources/be/match";
import {
	buildBePlacementIndex,
	fetchBePlaceSources,
	importBePlaces,
	loadBeLocator,
	readBePlaceSources,
} from "./sources/be/places";
import {
	BE_FILES,
	BE_SOURCE_IDS,
	BE_SOURCES,
	type BeSourceId,
	type ParseResult,
} from "./sources/be/types";
import { parseWallonia } from "./sources/be/wallonia";
import { SuppressedLines, type SuppressedLinesSummary } from "./suppressions";

/** A size floor and ceiling of a file: outside them the file is broken, not unusual. */
const FILE_BYTES = { min: 200, max: 60 * 1024 * 1024 };

export type BeRunOutcome = RunOutcome & { sourceErrors: Record<string, string> };

type SourceStats = {
	lines: number;
	rows: number;
	people: number;
	quarantined: number;
	bytes: number;
	skipped: Record<string, number>;
	counters: ParseResult["counters"];
	/** The date the list's records are of, when it dates them (the data page prints it). */
	listDate?: string | null;
};

type PreviousBeRun = {
	id: number;
	files: Record<string, { sha256: string; bytes: number }> | null;
};

async function parse(source: BeSourceId, data: Buffer): Promise<ParseResult> {
	if (source === "inami") return parseInami(data);
	return source === "vlaanderen" ? parseFlanders(data) : parseWallonia(data);
}

/** The address each list is downloaded from. */
function urlOf(source: BeSourceId, options: BeOptions): string {
	if (source === "inami") return options.inamiUrl;
	return source === "vlaanderen" ? options.vlaanderenUrl : options.wallonieUrl;
}

export async function runBe(options: BeOptions, log: Logger = console.log): Promise<BeRunOutcome> {
	const sql = connect(options.databaseUrl);
	const memory = startMemorySampler();
	try {
		const release = await acquireImportLock(sql);
		if (!release) throw new Error("Another import is running (advisory lock is held)");
		try {
			return await runLocked(sql, options, log, memory.peak);
		} finally {
			await release();
		}
	} finally {
		memory.stop();
		await sql.end();
	}
}

async function runLocked(
	sql: Sql,
	options: BeOptions,
	log: Logger,
	peakRss: () => number,
): Promise<BeRunOutcome> {
	const [run] = await sql<{ id: number }[]>`
		INSERT INTO directory.etl_runs (source, status, scope, dry_run, approved_run_id)
		VALUES ('be', 'running', ${JSON.stringify({ sources: options.sources })}::text::jsonb,
			${options.dryRun}, ${options.approveRunId})
		RETURNING id
	`;
	if (!run) throw new Error("Could not create the etl_runs row");
	const runId = run.id;
	log(
		`Run ${runId}: Belgium, Flanders' care facilities, Wallonia's care homes and INAMI's maisons médicales (${options.sources.join(", ")})${options.dryRun ? " (dry run)" : ""}`,
	);

	const timer = new StepTimer(log);
	const started = performance.now();
	const stats: Record<string, unknown> = {};
	const guards: GuardCheck[] = [];
	const sourceErrors: Record<string, string> = {};
	let files: SourceFile[] = [];
	const createdWorkDir = !options.workDir && !options.sourceDir;
	const workDir =
		options.workDir ??
		(options.sourceDir ? null : await mkdtemp(join(tmpdir(), "apercura-etl-be-")));

	const finish = async (status: RunStatus, error?: string): Promise<BeRunOutcome> => {
		stats.durationMs = Math.round(performance.now() - started);
		stats.steps = timer.durations;
		if (Object.keys(sourceErrors).length > 0) stats.sourceErrors = sourceErrors;
		const fileInfo = Object.fromEntries(
			files.map((file) => [
				file.key,
				{
					url: file.url,
					resolvedUrl: file.resolvedUrl,
					bytes: file.bytes,
					sha256: file.sha256,
					lastModified: file.lastModified,
				},
			]),
		);
		await sql`
			UPDATE directory.etl_runs SET
				status = ${status},
				files = ${JSON.stringify(fileInfo)}::text::jsonb,
				stats = ${JSON.stringify(stats)}::text::jsonb,
				guards = ${JSON.stringify(guards)}::text::jsonb,
				error = ${error ?? null},
				peak_rss_bytes = ${peakRss()},
				finished_at = now()
			WHERE id = ${runId}
		`;
		if (createdWorkDir && workDir) await rm(workDir, { recursive: true, force: true });
		return { runId, status, stats, guards, sourceErrors };
	};

	try {
		// 1. The lists: each on its own, so one failing download never stops the other.
		files = await timer.run("fetch sources", async () => {
			const fetched: SourceFile[] = [];
			for (const key of options.sources) {
				try {
					const file = options.sourceDir
						? await inspectLocalFile(key, join(options.sourceDir, BE_FILES[key]), false)
						: await downloadFile({
								key,
								url: urlOf(key, options),
								path: join(workDir ?? tmpdir(), BE_FILES[key]),
								text: false,
							});
					if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
						throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
					}
					fetched.push(file);
					log(
						`${key}: ${file.bytes} bytes, sha256 ${file.sha256.slice(0, 12)} (${file.resolvedUrl})`,
					);
				} catch (error) {
					const message = `fetch: ${error instanceof Error ? error.message : String(error)}`;
					sourceErrors[key] = message;
					log(`${key}: left out of this run (${message})`);
				}
			}
			return fetched;
		});
		if (files.length === 0) return await finish("failed", "no Belgian list could be fetched");

		const previous = await previousBeRun(sql);
		if (
			previous?.files &&
			!options.force &&
			!options.dryRun &&
			options.approveRunId === null &&
			Object.keys(sourceErrors).length === 0 &&
			files.length === Object.keys(previous.files).length &&
			files.every((file) => previous.files?.[file.key]?.sha256 === file.sha256)
		) {
			log(`Files unchanged since run ${previous.id}: nothing to do`);
			stats.unchangedSince = previous.id;
			stats.outbox = await drainOutbox(sql, {
				appUrl: options.appUrl,
				secret: options.revalidateSecret,
				log,
			});
			return await finish("skipped");
		}
		const approved = await checkBeApproval(sql, options.approveRunId, files);

		// 2. Places (once, or with `etl:places --country be`).
		let locator = await loadBeLocator(sql);
		if (!locator) {
			stats.places = await timer.run("import Belgian places", async () => {
				if (options.sourceDir) {
					return importBePlaces(sql, await readBePlaceSources(options.sourceDir), runId);
				}
				return importBePlaces(
					sql,
					await fetchBePlaceSources(workDir ?? tmpdir(), options.today, options.placesUrls),
					runId,
				);
			});
			locator = await loadBeLocator(sql);
		}
		if (!locator) return await finish("failed", "Belgium's places could not be imported");

		// 3. Parse and check each list.
		const results: ParseResult[] = [];
		const sourceStats: Record<string, SourceStats> = {};
		const quarantineSamples: { source: string; lineNo: number; reason: string }[] = [];
		const suppressedLines: Record<string, SuppressedLinesSummary[string] | null> = {};
		await timer.run("parse sources", async () => {
			for (const source of options.sources) {
				if (sourceErrors[source]) continue;
				const file = files.find((candidate) => candidate.key === source);
				if (!file) continue;
				let result: ParseResult;
				try {
					result = await parse(source, await readFile(file.path));
				} catch (error) {
					sourceErrors[source] = `parse: ${error instanceof Error ? error.message : String(error)}`;
					log(`${source}: left out of this run (${sourceErrors[source]})`);
					continue;
				}
				// Counted as the list holds them: a suppression never looks like a shrinking list.
				const rowCount = result.rows.length;
				// GDPR objections: the rows of a suppressed place are dropped here, before anything is
				// staged, and so are quarantined samples that name one (#116).
				const scheme = BE_SOURCES[source].scheme;
				const suppressed = await SuppressedLines.load(sql, { country: "BE", idScheme: scheme });
				result = {
					...result,
					rows: result.rows.filter(
						(row) => !suppressed.skip(source, [row.nationalId], 0, 1, row.professionCode),
					),
					quarantined: result.quarantined.filter(
						(line) => !suppressed.skip(source, line.sample.split("|"), -1, -1),
					),
				};
				suppressedLines[source] = suppressed.summary().BE ?? null;
				const current: SourceStats = {
					lines: result.lines,
					rows: rowCount,
					people: rowCount,
					quarantined: result.quarantined.length,
					bytes: file.bytes,
					skipped: result.skipped,
					counters: result.counters,
					listDate: result.listDate,
				};
				sourceStats[source] = current;
				for (const line of result.quarantined.slice(0, 20)) {
					quarantineSamples.push({ source, lineNo: line.lineNo, reason: line.reason });
				}
				const previousStats = await previousSourceStats(sql, source);
				// A file from another address (the Walloon list moved from ODWB's JSON to the Public
				// Service of Wallonia's CSV, #280) has another size for the same records: its rows are
				// compared, never its bytes.
				const before =
					previousStats && previousStats.url !== file.url
						? { ...previousStats, bytes: undefined }
						: previousStats;
				const checks = checkBeSource(source, current, before);
				const broken = checks.filter((check) => !check.ok && !check.approvable);
				guards.push(...checks);
				if (broken.length > 0) {
					sourceErrors[source] = `guards: ${broken.map((check) => check.detail).join("; ")}`;
					log(`${source}: left out of this run (${sourceErrors[source]})`);
					continue;
				}
				results.push(result);
				log(
					`${source}: ${result.lines} records, ${rowCount} listed, ${current.quarantined} quarantined, skipped ${JSON.stringify(result.skipped)}, ${JSON.stringify(result.counters)}`,
				);
			}
		});
		stats.sources = sourceStats;
		stats.quarantine = { samples: quarantineSamples };
		stats.suppressedLines = suppressedLines;
		if (results.length === 0) return await finish("failed", "no Belgian list passed its checks");
		const fileVerdict = verdict(
			guards.filter((check) =>
				results.some((result) => check.name.startsWith(`${result.source}.`)),
			),
			approved,
		);
		if (!fileVerdict.ok) {
			log(
				`Guards failed: ${fileVerdict.blocking.map((check) => `${check.name} (${check.detail})`).join("; ")}`,
			);
			return await finish(fileVerdict.approvable ? "blocked" : "failed", "source guards failed");
		}

		// 4. Placing.
		const index = buildBePlacementIndex(locator);
		const loaded = results.map((result) => result.source);
		const siteSources = loaded.map((source) => BE_SOURCES[source].siteSource);
		// INAMI's centres are matched against the regional lists' places: those of a list left out
		// of the run are read from the directory.
		const known = loaded.includes("inami")
			? await knownPlaces(
					sql,
					BE_SOURCE_IDS.filter((source) => source !== "inami" && !loaded.includes(source)),
				)
			: [];
		const batch = buildBeBatch(results, index, known);
		stats.batch = {
			facilities: batch.people.length,
			sites: batch.sites.length,
			placement: batch.placement,
			bySource: batch.bySource,
			matching: batch.matching,
		};
		log(
			`placed: ${batch.placement.byCode} by their NIS code, ${batch.placement.byPostcode} by their postcode, ${batch.placement.byTown} by their town, ${batch.placement.byPoint} by their point, ${batch.placement.unplaced} left out; ${batch.placement.atPoint} at their list's point, ${batch.placement.centre} at their municipality's centre, ${batch.placement.withoutPoint} from a list without points at their municipality's centre`,
		);
		if (loaded.includes("inami")) {
			log(
				`INAMI's centres: ${batch.matching.centres} placed, ${batch.matching.own} with a page of their own, ${batch.matching.matched} a regional list's place, ${batch.matching.ambiguous} ambiguous and left out`,
			);
		}

		// 5. Merge, in one transaction.
		const ctx = {
			runId,
			country: "BE",
			professions: [...BE_DEFAULT_PROFESSIONS],
			department: null,
		};
		const merged = await sql.begin(async (tx) => {
			await syncTaxonomy(tx);
			const merge: Record<string, unknown> = {};
			merge.staged = await timer.run("stage", () => stageBe(tx, batch));
			const placeChecks = checkBePlaces(batch.placement);
			const placeVerdict = verdict(placeChecks, approved);
			if (!placeVerdict.ok) {
				await tx.rollback();
				return { committed: false, merge, breakers: placeChecks, verdict: placeVerdict };
			}
			const sites = await timer.run("merge sites", () => mergeBeSites(tx));
			merge.sites = { inserted: sites.inserted, updated: sites.updated };
			merge.practitioners = await timer.run("merge places of care", () => mergeBePractitioners(tx));
			merge.activities = await timer.run("merge activities", () => mergeBeActivities(tx, loaded));
			merge.merged = await markBeMerged(tx);
			merge.absences = await markBeMissing(tx, loaded);
			merge.suppressions = await applySuppressions(tx, runId);
			// Statistics for what this transaction wrote, which autovacuum cannot see (#90).
			await timer.run("analyze merged tables", () => analyzeTables(tx, MERGED_TABLES));
			const derived = await timer.run("derived fields", () =>
				recomputeDerived(tx, ctx, siteSources),
			);
			merge.removedSites = derived.removedSites.length;
			merge.indexableChanged = derived.indexableChanged;
			await timer.run("analyze derived fields", () => analyzeTables(tx, DERIVED_TABLES));
			const examples = await unpublishedExamples(tx, "BE");
			const models = await timer.run("read models", () => refreshReadModels(tx, runId, "BE"));
			merge.readModels = models;
			merge.siteTags = await enqueueSiteTags(tx, runId, [...sites.ids, ...derived.removedSites]);
			await timer.run("analyze read models", () => analyzeTables(tx, READ_MODEL_TABLES));
			const orphans = await timer.run("orphan check", () => orphanedPages(tx, "BE"));
			merge.orphans = orphans.count;
			const breakers = [
				...placeChecks,
				// Suppressed pages were deleted before the refresh: they never count as unpublished.
				...checkBreakers(models.pages),
				...checkOrphans(orphans),
			];
			const breakerVerdict = verdict(breakers, approved);
			const [totals] = await tx<Record<string, number>[]>`
				SELECT
					(SELECT count(*) FROM directory.practitioners WHERE country = 'BE' AND status = 'active')::integer AS facilities,
					(SELECT count(*) FROM directory.practitioners WHERE country = 'BE' AND indexable)::integer AS indexable,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'BE' AND source LIKE 'be-%' AND removed_at IS NULL)::integer AS sites,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'BE' AND source LIKE 'be-%' AND removed_at IS NULL AND geo_source = 'centroid')::integer AS centroid,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'BE' AND source LIKE 'be-%' AND removed_at IS NULL AND geo_precision = 'address')::integer AS "atPoint",
					(SELECT count(*) FROM directory.sites WHERE country_code = 'BE' AND source LIKE 'be-%' AND removed_at IS NULL AND location IS NULL)::integer AS unlocated,
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'BE')::integer AS "listingPages",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'BE' AND indexable)::integer AS listings,
					(SELECT count(*) FROM directory.invalidation_outbox)::integer AS outbox
			`;
			const [byProfession] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(profession_code, n) AS counts FROM (
					SELECT profession_code, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'BE' AND status = 'active' GROUP BY 1
				) x
			`;
			merge.totals = { ...totals, byProfession: byProfession?.counts ?? {} };
			if (!breakerVerdict.ok) {
				merge.blockedExamples = examples;
				await tx.rollback();
				return { committed: false, merge, breakers, verdict: breakerVerdict };
			}
			if (options.dryRun) {
				await tx.rollback();
				return { committed: false, merge, breakers, verdict: breakerVerdict };
			}
			return { committed: true, merge, breakers, verdict: breakerVerdict };
		});
		Object.assign(stats, merged.merge);
		guards.push(...merged.breakers);

		if (!merged.committed) {
			if (!merged.verdict.ok) {
				log(
					`Circuit breaker tripped, rolled back: ${merged.verdict.blocking.map((check) => check.detail).join("; ")}`,
				);
				log(`Review run ${runId}, then rerun with --approve=${runId}`);
				return await finish("blocked", "circuit breaker");
			}
			log("Dry run: rolled back");
			return await finish("dry_run");
		}

		// 6. After COMMIT: drain the cache invalidation outbox.
		stats.outbox = await timer.run("revalidation", () =>
			drainOutbox(sql, { appUrl: options.appUrl, secret: options.revalidateSecret, log }),
		);
		return await finish("succeeded");
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		log(`Run ${runId} failed: ${message}`);
		await finish("failed", message).catch(() => {});
		throw error;
	}
}

/**
 * The active places of the given regional lists, as INAMI's centres are matched against them: a
 * list left out of the run keeps its places, which a centre must not duplicate.
 */
async function knownPlaces(sql: Sql, sources: readonly BeSourceId[]): Promise<BeKnownPlace[]> {
	if (sources.length === 0) return [];
	const schemes = sources.map((source) => BE_SOURCES[source].scheme);
	const siteSources = sources.map((source) => BE_SOURCES[source].siteSource);
	const rows = await sql<
		{
			idScheme: BeKnownPlace["idScheme"];
			nationalId: string;
			name: string;
			street: string;
			postcode: string;
			siteSource: string;
			siteKey: string;
		}[]
	>`
		SELECT p.id_scheme AS "idScheme", p.national_id AS "nationalId", p.last_name AS name,
			s.address_line AS street, s.postcode, s.source AS "siteSource", s.source_key AS "siteKey"
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			AND s.source = ANY (${siteSources}::text[])
		WHERE p.country = 'BE' AND p.status = 'active' AND p.id_scheme = ANY (${schemes}::text[])
			AND s.address_line IS NOT NULL AND s.postcode IS NOT NULL
	`;
	return rows;
}

/**
 * The last successful Belgian run (the files compared against), or null when it left a list out:
 * such a run never makes the next one skip.
 */
async function previousBeRun(sql: Sql): Promise<PreviousBeRun | null> {
	const [row] = await sql<(PreviousBeRun & { partial: boolean })[]>`
		SELECT id, files, stats ? 'sourceErrors' AS partial FROM directory.etl_runs
		WHERE source = 'be' AND status = 'succeeded' AND stats ? 'sources'
		ORDER BY id DESC
		LIMIT 1
	`;
	return row && !row.partial ? { id: row.id, files: row.files } : null;
}

/**
 * A list's stats in the last successful run that read it (it may have been left out since), with
 * the address its file was downloaded from.
 */
async function previousSourceStats(
	sql: Sql,
	source: BeSourceId,
): Promise<(SourceStats & { url: string | null }) | null> {
	const [row] = await sql<{ stats: SourceStats; url: string | null }[]>`
		SELECT stats -> 'sources' -> ${source} AS stats, files -> ${source} ->> 'url' AS url
		FROM directory.etl_runs
		WHERE source = 'be' AND status = 'succeeded' AND stats -> 'sources' ? ${source}
			AND NOT coalesce(stats -> 'sourceErrors' ? ${source}, false)
		ORDER BY id DESC
		LIMIT 1
	`;
	return row?.stats ? { ...row.stats, url: row.url } : null;
}

/** `--approve=<id>`: the run must be a blocked Belgian run that saw exactly the same files. */
async function checkBeApproval(sql: Sql, runId: number | null, files: SourceFile[]) {
	if (runId === null) return false;
	const [blocked] = await sql<
		{ status: string; files: Record<string, { sha256: string }> | null }[]
	>`
		SELECT status, files FROM directory.etl_runs WHERE id = ${runId} AND source = 'be'
	`;
	if (!blocked) throw new Error(`--approve: run ${runId} is not a Belgian run`);
	if (blocked.status !== "blocked") {
		throw new Error(`--approve: run ${runId} is ${blocked.status}, not blocked`);
	}
	const same =
		files.length === Object.keys(blocked.files ?? {}).length &&
		files.every((file) => blocked.files?.[file.key]?.sha256 === file.sha256);
	if (!same) throw new Error(`--approve: the files changed since run ${runId}; review again`);
	return true;
}

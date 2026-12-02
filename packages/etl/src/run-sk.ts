/**
 * `etl:sk`: nightly import of the health facilities and pharmacies of the two Slovak
 * self-governing regions whose eVÚC registers are open (the Banská Bystrica region's, CC BY, and
 * the Trnava region's, CC BY 4.0) into the shared directory, `country = 'SK'`.
 *
 * each layer on its own, one after the other: its item (the licence must still be open), its
 * description (its last edit) and its features, page by page (checksummed) -> unchanged layers
 * end the run (exit 0, a cheap no-op) -> places and the locator (once: GeoNames' regions,
 * districts, municipalities and postcodes) -> per-layer guards (quarantine, floors, changes since
 * the last success) -> placing (each facility in its municipality) -> one merge transaction
 * (sites, pages, activities, absences, suppressions, derived fields, read models) -> circuit
 * breakers on Slovakia's own pages -> COMMIT -> drain the outbox.
 *
 * A layer that cannot be fetched, read or checked (its licence changed) is left out of the run
 * and keeps its pages (they are neither updated nor counted missing); the run says so in
 * `stats.sourceErrors` and the command exits with code 3. Each layer is dated by its last edit,
 * recorded as its file's `lastModified`, and Trnava's facilities by the date their rows carry
 * (`listDate`), which the data page prints.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SK_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { SkOptions } from "./config";
import {
	checkBreakers,
	checkOrphans,
	checkSkPlaces,
	checkSkSource,
	type GuardCheck,
	verdict,
} from "./guards";
import { acquireImportLock, connect, type Sql } from "./lib/db";
import { inspectLocalFile, type SourceFile, sleep } from "./lib/files";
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
	buildSkBatch,
	markSkMissing,
	mergeSkActivities,
	mergeSkPractitioners,
	mergeSkSites,
	stageSk,
} from "./merge-sk";
import { drainOutbox } from "./outbox";
import type { Logger, RunOutcome, RunStatus } from "./run-fr";
import { StepTimer, startMemorySampler } from "./run-fr";
import { checkSkLayer, fetchSkLayer, parseSkLayer, readSkLayerFiles } from "./sources/sk/evuc";
import {
	buildSkPlacementIndex,
	fetchSkPlaceSources,
	importSkPlaces,
	loadSkLocator,
	readSkPlaceSources,
} from "./sources/sk/places";
import {
	type ParseResult,
	SK_SITE_SOURCE,
	SK_SOURCES,
	type SkSourceId,
	skFileKey,
} from "./sources/sk/types";
import { SuppressedLines, type SuppressedLinesSummary } from "./suppressions";

/** A size floor and ceiling per layer: outside them the file is broken, not unusual. */
const FILE_BYTES = { min: 5_000, max: 50 * 1024 * 1024 };

/** The pause between two layers: one request at a time, never a burst. */
const POLITE_PAUSE_MS = 1_000;

export type SkRunOutcome = RunOutcome & { sourceErrors: Record<string, string> };

export async function runSk(options: SkOptions, log: Logger = console.log): Promise<SkRunOutcome> {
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

type SourceStats = {
	lines: number;
	rows: number;
	people: number;
	quarantined: number;
	bytes: number;
	skipped: Record<string, number>;
	counters: ParseResult["counters"];
	/** The layer's licence, as its item names it. */
	licence: string;
	/** The layer's last edit (`YYYY-MM-DD`). */
	lastEdit: string | null;
	/** The date of the layer's data: the newest date its rows carry, else its last edit. */
	listDate: string | null;
};

type PreviousSkRun = {
	id: number;
	files: Record<string, { sha256?: string; bytes?: number }> | null;
};

type FetchedLayer = {
	source: SkSourceId;
	file: SourceFile;
	licence: string;
	lastEdit: string | null;
};

async function runLocked(
	sql: Sql,
	options: SkOptions,
	log: Logger,
	peakRss: () => number,
): Promise<SkRunOutcome> {
	const scope = { sources: options.sources, asOf: options.today };
	const [run] = await sql<{ id: number }[]>`
		INSERT INTO directory.etl_runs (source, status, scope, dry_run, approved_run_id)
		VALUES ('sk', 'running', ${JSON.stringify(scope)}::text::jsonb, ${options.dryRun}, ${options.approveRunId})
		RETURNING id
	`;
	if (!run) throw new Error("Could not create the etl_runs row");
	const runId = run.id;
	log(
		`Run ${runId}: Slovakia, layers ${options.sources.join(",")}${options.dryRun ? " (dry run)" : ""}`,
	);

	const timer = new StepTimer(log);
	const started = performance.now();
	const stats: Record<string, unknown> = {};
	const guards: GuardCheck[] = [];
	const sourceErrors: Record<string, string> = {};
	let layers: FetchedLayer[] = [];
	let placesDate: string | null = null;
	const createdWorkDir = !options.workDir && !options.sourceDir;
	const workDir =
		options.workDir ??
		(options.sourceDir ? null : await mkdtemp(join(tmpdir(), "apercura-etl-sk-")));

	const finish = async (status: RunStatus, error?: string): Promise<SkRunOutcome> => {
		stats.durationMs = Math.round(performance.now() - started);
		stats.steps = timer.durations;
		if (Object.keys(sourceErrors).length > 0) stats.sourceErrors = sourceErrors;
		const fileInfo: Record<string, unknown> = Object.fromEntries(
			layers.map(({ file }) => [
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
		// The day the places the facilities were placed with were read.
		if (placesDate) fileInfo["sk-geonames"] = { lastModified: placesDate };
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
		if (createdWorkDir && workDir) {
			// A blocked run keeps its files: the layers change every night, so only the same files
			// can be approved (`--approve=<id> --source-dir <dir>`).
			if (status === "blocked") {
				log(`Files kept in ${workDir}: rerun with --approve=${runId} --source-dir ${workDir}`);
			} else {
				await rm(workDir, { recursive: true, force: true });
			}
		}
		return { runId, status, stats, guards, sourceErrors };
	};

	try {
		// 1. Each layer on its own, so one broken layer never stops the others.
		layers = await timer.run("fetch layers", async () => {
			const fetched: FetchedLayer[] = [];
			for (const [index, source] of options.sources.entries()) {
				const config = SK_SOURCES[source];
				try {
					const dir = options.sourceDir ?? workDir ?? tmpdir();
					if (!options.sourceDir) {
						if (index > 0) await sleep(POLITE_PAUSE_MS);
						await fetchSkLayer(source, dir, options.layerUrls[source]);
					}
					const saved = await readSkLayerFiles(source, dir);
					const info = checkSkLayer(source, saved.item, saved.layer);
					const file = await inspectLocalFile(
						skFileKey(source),
						join(dir, config.files.features),
						true,
					);
					file.url = options.sourceDir ? file.url : options.layerUrls[source];
					file.resolvedUrl = file.url;
					// A layer is dated by its last edit, never by the day it was downloaded.
					file.lastModified = info.lastEdit ?? (options.sourceDir ? file.lastModified : null);
					if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
						throw new Error(`${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`);
					}
					fetched.push({ source, file, licence: info.licence, lastEdit: info.lastEdit });
					log(
						`${source}: ${file.bytes} bytes, sha256 ${file.sha256.slice(0, 12)}, licence "${info.licence}", last edit ${info.lastEdit ?? "unknown"}`,
					);
				} catch (error) {
					sourceErrors[source] = `fetch: ${error instanceof Error ? error.message : String(error)}`;
					log(`${source}: left out of this run (${sourceErrors[source]})`);
				}
			}
			return fetched;
		});
		if (layers.length === 0) return await finish("failed", "no Slovak layer could be fetched");

		const previous = await previousSkRun(sql);
		if (
			previous?.files &&
			!options.force &&
			!options.dryRun &&
			options.approveRunId === null &&
			Object.keys(sourceErrors).length === 0 &&
			layers.every(({ file }) => previous.files?.[file.key]?.sha256 === file.sha256) &&
			Object.keys(previous.files).filter((key) => key.startsWith("sk-") && key !== "sk-geonames")
				.length === layers.length
		) {
			log(`Layers unchanged since run ${previous.id}: nothing to do`);
			stats.unchangedSince = previous.id;
			stats.outbox = await drainOutbox(sql, {
				appUrl: options.appUrl,
				secret: options.revalidateSecret,
				log,
			});
			return await finish("skipped");
		}
		const approved = await checkSkApproval(
			sql,
			options.approveRunId,
			layers.map(({ file }) => file),
		);

		// 2. Places and the locator (once, or with `etl:places --country sk`).
		let locator = await loadSkLocator(sql);
		const [{ places } = { places: 0 }] = await sql<{ places: number }[]>`
			SELECT count(*)::integer AS places FROM directory.places WHERE country = 'SK'
		`;
		if (places === 0 || !locator) {
			stats.places = await timer.run("import Slovak places", async () =>
				importSkPlaces(
					sql,
					options.sourceDir
						? await readSkPlaceSources(options.sourceDir)
						: await fetchSkPlaceSources(workDir ?? tmpdir(), options.today, options.placesUrls),
					runId,
				),
			);
			locator = await loadSkLocator(sql);
		}
		if (!locator) return await finish("failed", "no Slovak places to place the facilities");
		placesDate = locator.date;

		// 3. Parse and check each layer.
		const results: ParseResult[] = [];
		const sourceStats: Record<string, SourceStats> = {};
		const quarantineSamples: { source: string; lineNo: number; reason: string }[] = [];
		const suppressedLines: Record<string, SuppressedLinesSummary[string] | null> = {};
		await timer.run("parse layers", async () => {
			for (const { source, file, licence, lastEdit } of layers) {
				const config = SK_SOURCES[source];
				let result: ParseResult;
				try {
					result = parseSkLayer(source, await readFile(file.path, "utf8"));
				} catch (error) {
					sourceErrors[source] = `parse: ${error instanceof Error ? error.message : String(error)}`;
					log(`${source}: left out of this run (${sourceErrors[source]})`);
					continue;
				}
				// Counted as the layer holds them: a suppression never looks like a shrinking layer.
				const rowCount = result.rows.length;
				// GDPR objections: the rows of a suppressed page are dropped here, before anything is
				// staged, and so are quarantined samples that name one (#116).
				const suppressed = await SuppressedLines.load(sql, {
					country: "SK",
					idScheme: config.idScheme,
				});
				result = {
					...result,
					rows: result.rows.filter(
						(row) => !suppressed.skip(source, [row.nationalId], 0, 1, row.professionCode),
					),
					quarantined: result.quarantined.filter(
						(line) => !suppressed.skip(source, [line.sample.split("#")[0] ?? ""], 0, 1),
					),
				};
				suppressedLines[source] = suppressed.summary().SK ?? null;
				const lastEditDay = lastEdit ? lastEdit.slice(0, 10) : null;
				const current: SourceStats = {
					lines: result.lines,
					rows: rowCount,
					people: rowCount,
					quarantined: result.quarantined.length,
					bytes: file.bytes,
					skipped: result.skipped,
					counters: result.counters,
					licence,
					lastEdit: lastEditDay,
					listDate: result.rowsDate ?? lastEditDay,
				};
				sourceStats[source] = current;
				for (const line of result.quarantined.slice(0, 20)) {
					quarantineSamples.push({ source, lineNo: line.lineNo, reason: line.reason });
				}
				const before = await previousSourceStats(sql, source);
				const checks = checkSkSource(source, current, before);
				const broken = checks.filter((check) => !check.ok && !check.approvable);
				guards.push(...checks);
				if (broken.length > 0) {
					sourceErrors[source] = `guards: ${broken.map((check) => check.detail).join("; ")}`;
					log(`${source}: left out of this run (${sourceErrors[source]})`);
					continue;
				}
				results.push(result);
				log(
					`${source}: ${result.lines} features, ${rowCount} facilities read (${JSON.stringify(result.counters.kinds)}), ${current.quarantined} quarantined, skipped ${JSON.stringify(result.skipped)}, ${result.counters.namedAfterDoctor} named after a doctor, ${result.counters.mobilesLeftOut} mobile numbers left out, data of ${current.listDate ?? "unknown"}`,
				);
			}
		});
		stats.sources = sourceStats;
		stats.quarantine = { samples: quarantineSamples };
		stats.suppressedLines = suppressedLines;
		if (results.length === 0) return await finish("failed", "no Slovak layer passed its checks");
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
			return await finish(fileVerdict.approvable ? "blocked" : "failed", "layer guards failed");
		}

		// 4. Placing: each facility in its municipality.
		const batch = buildSkBatch(results, buildSkPlacementIndex(locator));
		stats.batch = {
			pages: batch.people.length,
			sites: batch.sites.length,
			placement: batch.placement,
		};
		log(
			`placed: ${batch.placement.byCode} by their municipality's code, ${batch.placement.byName} by its name, ${batch.placement.byPostcode} by their postcode, ${batch.placement.unplaced} left out, ${batch.placement.outsideRegion} outside their register's region`,
		);
		const loadedSources = results.map((result) => SK_SOURCES[result.source].registry);
		const loadedSchemes = results.map((result) => SK_SOURCES[result.source].idScheme);

		// 5. Merge, in one transaction.
		const ctx = {
			runId,
			country: "SK",
			professions: [...SK_DEFAULT_PROFESSIONS],
			department: null,
		};
		const merged = await sql.begin(async (tx) => {
			await syncTaxonomy(tx);
			const merge: Record<string, unknown> = {};
			merge.staged = await timer.run("stage", () => stageSk(tx, batch));
			const placeChecks = checkSkPlaces(batch.placement);
			const placeVerdict = verdict(placeChecks, approved);
			if (!placeVerdict.ok) {
				await tx.rollback();
				return { committed: false, merge, breakers: placeChecks, verdict: placeVerdict };
			}
			const sites = await timer.run("merge sites", () => mergeSkSites(tx));
			merge.sites = { inserted: sites.inserted, updated: sites.updated };
			merge.practitioners = await timer.run("merge facilities", () => mergeSkPractitioners(tx));
			merge.activities = await timer.run("merge activities", () =>
				mergeSkActivities(tx, loadedSources),
			);
			merge.absences = await markSkMissing(tx, loadedSchemes);
			merge.suppressions = await applySuppressions(tx, runId);
			// Statistics for what this transaction wrote, which autovacuum cannot see (#90).
			await timer.run("analyze merged tables", () => analyzeTables(tx, MERGED_TABLES));
			const derived = await timer.run("derived fields", () =>
				recomputeDerived(tx, ctx, [SK_SITE_SOURCE]),
			);
			merge.removedSites = derived.removedSites.length;
			merge.indexableChanged = derived.indexableChanged;
			await timer.run("analyze derived fields", () => analyzeTables(tx, DERIVED_TABLES));
			const examples = await unpublishedExamples(tx, "SK");
			const models = await timer.run("read models", () => refreshReadModels(tx, runId, "SK"));
			merge.readModels = models;
			merge.siteTags = await enqueueSiteTags(tx, runId, [...sites.ids, ...derived.removedSites]);
			await timer.run("analyze read models", () => analyzeTables(tx, READ_MODEL_TABLES));
			const orphans = await timer.run("orphan check", () => orphanedPages(tx, "SK"));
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
					(SELECT count(*) FROM directory.practitioners WHERE country = 'SK' AND status = 'active')::integer AS facilities,
					(SELECT count(*) FROM directory.practitioners WHERE country = 'SK' AND indexable)::integer AS indexable,
					(SELECT count(*) FROM directory.sites WHERE source = ${SK_SITE_SOURCE} AND removed_at IS NULL)::integer AS sites,
					(SELECT count(*) FROM directory.sites WHERE source = ${SK_SITE_SOURCE} AND removed_at IS NULL AND geo_precision = 'address')::integer AS "withPoint",
					(SELECT count(*) FROM directory.sites WHERE source = ${SK_SITE_SOURCE} AND removed_at IS NULL AND phone IS NOT NULL)::integer AS "withPhone",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'SK')::integer AS "listingPages",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'SK' AND indexable)::integer AS listings,
					(SELECT count(*) FROM directory.invalidation_outbox)::integer AS outbox
			`;
			const [byProfession] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(profession_code, n) AS counts FROM (
					SELECT profession_code, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'SK' AND status = 'active' GROUP BY 1
				) x
			`;
			const [byListing] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(listing_slug, n) AS counts FROM (
					SELECT listing_slug, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'SK' AND indexable GROUP BY 1
				) x
			`;
			merge.totals = {
				...totals,
				byProfession: byProfession?.counts ?? {},
				indexableByListing: byListing?.counts ?? {},
			};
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

/** The last successful Slovak run (the files compared against). */
async function previousSkRun(sql: Sql): Promise<PreviousSkRun | null> {
	const [row] = await sql<PreviousSkRun[]>`
		SELECT id, files FROM directory.etl_runs
		WHERE source = 'sk' AND status = 'succeeded' AND stats ? 'sources'
		ORDER BY id DESC
		LIMIT 1
	`;
	return row ?? null;
}

/** A layer's stats in the last successful run that loaded it (it may have been left out since). */
async function previousSourceStats(sql: Sql, source: string): Promise<SourceStats | null> {
	const [row] = await sql<{ stats: SourceStats }[]>`
		SELECT stats -> 'sources' -> ${source} AS stats FROM directory.etl_runs
		WHERE source = 'sk' AND status = 'succeeded' AND stats -> 'sources' ? ${source}
			AND NOT coalesce(stats -> 'sourceErrors' ? ${source}, false)
		ORDER BY id DESC
		LIMIT 1
	`;
	return row?.stats ?? null;
}

/** `--approve=<id>`: the run must be a blocked Slovak run that saw exactly the same layers. */
async function checkSkApproval(sql: Sql, runId: number | null, files: SourceFile[]) {
	if (runId === null) return false;
	const [blocked] = await sql<
		{ status: string; files: Record<string, { sha256?: string }> | null }[]
	>`
		SELECT status, files FROM directory.etl_runs WHERE id = ${runId} AND source = 'sk'
	`;
	if (!blocked) throw new Error(`--approve: run ${runId} is not a Slovak run`);
	if (blocked.status !== "blocked") {
		throw new Error(`--approve: run ${runId} is ${blocked.status}, not blocked`);
	}
	const lists = Object.keys(blocked.files ?? {}).filter(
		(key) => key.startsWith("sk-") && key !== "sk-geonames",
	);
	const same =
		files.length === lists.length &&
		files.every((file) => blocked.files?.[file.key]?.sha256 === file.sha256);
	if (!same) throw new Error(`--approve: the layers changed since run ${runId}; review again`);
	return true;
}

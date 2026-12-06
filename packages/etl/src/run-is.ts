/**
 * `etl:is`: weekly import of Iceland's pharmacies, pharmacy branches and medical centres into the
 * shared directory, `country = 'IS'`, from the Icelandic Medicines Agency's (Lyfjastofnun) lists
 * of the places it supervises, read from the public API its pages are built from and reused under
 * the permission of its legal disclaimer, with the sources cited by their subpages.
 *
 * both lists (JSON, checksummed, retried) -> unchanged lists end the run (exit 0, a cheap no-op)
 * -> guards (quarantine, floors, changes since the last success, per list) -> places (once:
 * GeoNames' regions, municipalities, localities and postcodes) -> placing (each place in the
 * municipality of its postcode, at its postcode's point) -> one merge transaction (sites, places,
 * activities, absences, suppressions, derived fields, read models, ANALYZE points as in #90) ->
 * circuit breakers on Iceland's own pages -> COMMIT -> drain the outbox.
 *
 * When either list cannot be fetched or read, the run fails (exit code 1) and the pages stay as
 * they are, `sourceErrors` saying why: a place missing from a list the run could not read must
 * never be counted missing. A blocked run keeps its files and is approved on those same files
 * (`--approve=<id> --source-dir <dir>`, the directory the run names).
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IS_SCHEME_IDS } from "@apercura/core/country";
import { IS_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { IsOptions } from "./config";
import { finishImportRun } from "./finish-import-run";
import {
	checkBreakers,
	checkIsPlaces,
	checkIsSource,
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
	buildIsBatch,
	markIsMissing,
	mergeIsActivities,
	mergeIsPractitioners,
	mergeIsSites,
	stageIs,
} from "./merge-is";
import type { Logger, RunOutcome, RunStatus } from "./run-fr";
import { StepTimer, startMemorySampler } from "./run-fr";
import { parseIsList } from "./sources/is/lists";
import { IS_MAPPED_URL, parseIsMapped } from "./sources/is/mapped";
import {
	buildIsPlacementIndex,
	fetchIsPlaceSources,
	importIsPlaces,
	loadIsLocator,
	readIsPlaceSources,
} from "./sources/is/places";
import {
	IS_FILES,
	IS_SITE_SOURCES,
	IS_SOURCES,
	type IsPlace,
	type IsSourceId,
	type ParseResult,
} from "./sources/is/types";
import { SuppressedLines, type SuppressedLinesSummary } from "./suppressions";

/** A size floor and ceiling of each list: outside them it is broken, not unusual. */
const FILE_BYTES: Readonly<Record<IsSourceId, { min: number; max: number }>> = {
	apotek: { min: 5_000, max: 5 * 1024 * 1024 },
	laeknastodvar: { min: 500, max: 1024 * 1024 },
	mapped: { min: 1000, max: 1024 * 1024 },
};

export type IsRunOutcome = RunOutcome & { sourceErrors: Record<string, string> };

type SourceStats = {
	lines: number;
	rows: number;
	people: number;
	quarantined: number;
	bytes: number;
	skipped: Record<string, number>;
	counters: ParseResult["counters"];
};

export async function runIs(options: IsOptions, log: Logger = console.log): Promise<IsRunOutcome> {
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

/** A list: from `--source-dir`, or downloaded from the agency's API. */
async function sourceFile(
	options: IsOptions,
	source: IsSourceId,
	workDir: string,
): Promise<SourceFile> {
	if (options.sourceDir) {
		return inspectLocalFile(source, join(options.sourceDir, IS_FILES[source]), true);
	}
	return downloadFile({
		key: source,
		url:
			source === "mapped"
				? IS_MAPPED_URL
				: source === "apotek"
					? options.pharmaciesUrl
					: options.medicalCentresUrl,
		path: join(workDir, IS_FILES[source]),
		text: true,
	});
}

async function runLocked(
	sql: Sql,
	options: IsOptions,
	log: Logger,
	peakRss: () => number,
): Promise<IsRunOutcome> {
	const selected: IsSourceId[] = options.includeMapped
		? [...IS_SOURCES, "mapped"]
		: [...IS_SOURCES];
	const [run] = await sql<{ id: number }[]>`
		INSERT INTO directory.etl_runs (source, status, scope, dry_run, approved_run_id)
		VALUES ('is', 'running', ${JSON.stringify({ sources: selected, asOf: options.today })}::text::jsonb,
			${options.dryRun}, ${options.approveRunId})
		RETURNING id
	`;
	if (!run) throw new Error("Could not create the etl_runs row");
	const runId = run.id;
	log(
		`Run ${runId}: Iceland, the Medicines Agency's pharmacies, branches and medical centres as of ${options.today}${options.dryRun ? " (dry run)" : ""}`,
	);

	const timer = new StepTimer(log);
	const started = performance.now();
	const stats: Record<string, unknown> = {};
	const guards: GuardCheck[] = [];
	const sourceErrors: Record<string, string> = {};
	const files: SourceFile[] = [];
	const createdWorkDir = !options.workDir && !options.sourceDir;
	const workDir =
		options.workDir ??
		(options.sourceDir ? null : await mkdtemp(join(tmpdir(), "apercura-etl-is-")));

	const finish = async (status: RunStatus, error?: string): Promise<IsRunOutcome> => {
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
		await finishImportRun(sql, {
			runId,
			status,
			fileInfo,
			stats,
			guards,
			error,
			peakRss: peakRss(),
			appUrl: options.appUrl,
			secret: options.revalidateSecret,
			log,
		});
		if (createdWorkDir && workDir) {
			// A blocked run keeps its files: the API answers today's lists only, so only the same
			// files can be approved (`--approve=<id> --source-dir <dir>`).
			if (status === "blocked") {
				log(`Files kept in ${workDir}: rerun with --approve=${runId} --source-dir ${workDir}`);
			} else {
				await rm(workDir, { recursive: true, force: true });
			}
		}
		return { runId, status, stats, guards, sourceErrors };
	};

	try {
		// 1. Both lists, from the API or the files of `--source-dir`.
		for (const source of selected) {
			try {
				const file = await timer.run(`fetch ${source}`, () =>
					sourceFile(options, source, workDir ?? tmpdir()),
				);
				const limits = FILE_BYTES[source];
				if (file.bytes < limits.min || file.bytes > limits.max) {
					throw new Error(`${file.bytes} bytes, outside ${limits.min}–${limits.max}`);
				}
				if (file.utf8Valid === false) throw new Error("not valid UTF-8");
				files.push(file);
				log(`${source}: ${file.bytes} bytes, sha256 ${file.sha256.slice(0, 12)}`);
			} catch (error) {
				sourceErrors[source] = `fetch: ${error instanceof Error ? error.message : String(error)}`;
			}
		}
		if (Object.keys(sourceErrors).length > 0) {
			return await finish("failed", Object.values(sourceErrors).join("; "));
		}

		const previous = await previousIsRun(sql);
		if (
			previous?.files &&
			!options.force &&
			!options.dryRun &&
			options.approveRunId === null &&
			files.every((file) => previous.files?.[file.key]?.sha256 === file.sha256)
		) {
			log(`Lists unchanged since run ${previous.id}: nothing to do`);
			stats.unchangedSince = previous.id;
			return await finish("skipped");
		}
		const approved = await checkIsApproval(sql, options.approveRunId, files);

		// 2. Places (once, or with `etl:places --country is`).
		const [{ places } = { places: 0 }] = await sql<{ places: number }[]>`
			SELECT count(*)::integer AS places FROM directory.places WHERE country = 'IS'
		`;
		if (places === 0) {
			stats.places = await timer.run("import Icelandic places", async () =>
				importIsPlaces(
					sql,
					options.sourceDir
						? await readIsPlaceSources(options.sourceDir)
						: await fetchIsPlaceSources(workDir ?? tmpdir(), options.today, options.placesUrls),
					runId,
				),
			);
		}
		const locator = await loadIsLocator(sql);
		if (!locator) {
			sourceErrors.places = "places: no Icelandic locator (run etl:places --country is)";
			return await finish("failed", sourceErrors.places);
		}

		// 3. Parse and check each list.
		// GDPR objections are kept per scheme: one set for each kind of place.
		const suppressed = new Map<string, SuppressedLines>();
		for (const idScheme of IS_SCHEME_IDS) {
			suppressed.set(idScheme, await SuppressedLines.load(sql, { country: "IS", idScheme }));
		}
		const key = (row: IsPlace) =>
			`${row.street}|${row.postcode}`
				.normalize("NFKC")
				.toLocaleLowerCase("is")
				.replace(/\s+/g, " ")
				.trim();
		const official = new Set<string>();
		const rows: IsPlace[] = [];
		const sourceStats: Record<string, SourceStats> = {};
		const samples: { source: string; lineNo: number; reason: string }[] = [];
		for (const file of files) {
			const source = file.key as IsSourceId;
			let result: ParseResult;
			try {
				result = await timer.run(`parse ${source}`, async () =>
					source === "mapped"
						? parseIsMapped(await readFile(file.path, "utf8"))
						: parseIsList(source, await readFile(file.path, "utf8")),
				);
			} catch (error) {
				sourceErrors[source] = `parse: ${error instanceof Error ? error.message : String(error)}`;
				return await finish("failed", sourceErrors[source]);
			}
			// Counted as the source holds them: a suppression never looks like a shrinking list.
			const rowCount = result.rows.length;
			if (source !== "mapped") for (const row of result.rows) official.add(key(row));
			// GDPR objections: the rows of a suppressed place are dropped here, before anything is
			// staged, and so are quarantined samples that name one (#116).
			rows.push(
				...result.rows.filter(
					(row) =>
						!suppressed.get(row.idScheme)?.skip(source, [row.nationalId], 0, 1, row.professionCode),
				),
			);
			const quarantined = result.quarantined.filter(
				(line) =>
					![...suppressed.values()].some((lines) => lines.skip(source, [line.sample], 0, 1)),
			);
			const current: SourceStats = {
				lines: result.lines,
				rows: rowCount,
				people: rowCount,
				quarantined: quarantined.length,
				bytes: file.bytes,
				skipped: result.skipped,
				counters: result.counters,
			};
			sourceStats[source] = current;
			samples.push(
				...quarantined
					.slice(0, 10)
					.map((line) => ({ source, lineNo: line.lineNo, reason: line.reason })),
			);
			guards.push(...checkIsSource(source, current, await previousSourceStats(sql, source)));
			log(
				`${source}: ${result.lines} entries, ${rowCount} places read (${JSON.stringify(result.counters.kinds)}), ${current.quarantined} quarantined, skipped ${JSON.stringify(result.skipped)}`,
			);
		}
		const suppressedLines: Record<string, SuppressedLinesSummary[string] | null> =
			Object.fromEntries(
				[...suppressed].map(([idScheme, lines]) => [idScheme, lines.summary().IS ?? null]),
			);
		stats.sources = sourceStats;
		stats.quarantine = { samples };
		stats.suppressedLines = suppressedLines;
		const fileVerdict = verdict(guards, approved);
		if (!fileVerdict.ok) {
			const detail = fileVerdict.blocking.map((check) => `${check.name} (${check.detail})`);
			log(`Guards failed: ${detail.join("; ")}`);
			if (!fileVerdict.approvable) sourceErrors.guards = detail.join("; ");
			return await finish(fileVerdict.approvable ? "blocked" : "failed", "source guards failed");
		}

		// 4. Placing: each place in the municipality of its postcode, else of its town.
		// An official centre at the same complete street/postcode takes precedence over a map object.
		const retained = rows.filter((row) => row.source !== "mapped" || !official.has(key(row)));
		const batch = buildIsBatch(retained, buildIsPlacementIndex(locator));
		stats.batch = {
			places: batch.people.length,
			sites: batch.sites.length,
			placement: batch.placement,
		};
		log(
			`placed: ${batch.placement.byPostcode} by their postcode, ${batch.placement.byTown} by their town, ${batch.placement.unplaced} left out`,
		);

		// 5. Merge, in one transaction.
		const ctx = {
			runId,
			country: "IS",
			professions: [...IS_DEFAULT_PROFESSIONS],
			department: null,
		};
		const merged = await sql.begin(async (tx) => {
			await syncTaxonomy(tx);
			const merge: Record<string, unknown> = {};
			merge.staged = await timer.run("stage", () => stageIs(tx, batch));
			const placeChecks = checkIsPlaces(batch.placement);
			const placeVerdict = verdict(placeChecks, approved);
			if (!placeVerdict.ok) {
				await tx.rollback();
				return { committed: false, merge, breakers: placeChecks, verdict: placeVerdict };
			}
			const sites = await timer.run("merge sites", () => mergeIsSites(tx));
			merge.sites = { inserted: sites.inserted, updated: sites.updated };
			merge.practitioners = await timer.run("merge places", () => mergeIsPractitioners(tx));
			merge.activities = await timer.run("merge activities", () => mergeIsActivities(tx));
			merge.absences = await markIsMissing(tx, options.includeMapped === true);
			merge.suppressions = await applySuppressions(tx, runId);
			// Statistics for what this transaction wrote, which autovacuum cannot see (#90).
			await timer.run("analyze merged tables", () => analyzeTables(tx, MERGED_TABLES));
			const derived = await timer.run("derived fields", () =>
				recomputeDerived(tx, ctx, Object.values(IS_SITE_SOURCES)),
			);
			merge.removedSites = derived.removedSites.length;
			merge.indexableChanged = derived.indexableChanged;
			await timer.run("analyze derived fields", () => analyzeTables(tx, DERIVED_TABLES));
			const examples = await unpublishedExamples(tx, "IS");
			const models = await timer.run("read models", () => refreshReadModels(tx, runId, "IS"));
			merge.readModels = models;
			merge.siteTags = await enqueueSiteTags(tx, runId, [...sites.ids, ...derived.removedSites]);
			await timer.run("analyze read models", () => analyzeTables(tx, READ_MODEL_TABLES));
			const orphans = await timer.run("orphan check", () => orphanedPages(tx, "IS"));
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
					(SELECT count(*) FROM directory.practitioners WHERE country = 'IS' AND status = 'active')::integer AS places,
					(SELECT count(*) FROM directory.practitioners WHERE country = 'IS' AND indexable)::integer AS indexable,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'IS' AND source = ANY (${Object.values(IS_SITE_SOURCES)}::text[]) AND removed_at IS NULL)::integer AS sites,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'IS' AND source = ANY (${Object.values(IS_SITE_SOURCES)}::text[]) AND removed_at IS NULL AND phone IS NOT NULL)::integer AS "withPhone",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'IS')::integer AS "listingPages",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'IS' AND indexable)::integer AS listings,
					(SELECT count(*) FROM directory.invalidation_outbox)::integer AS outbox
			`;
			const [byProfession] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(profession_code, n) AS counts FROM (
					SELECT profession_code, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'IS' AND status = 'active' GROUP BY 1
				) x
			`;
			const [byListing] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(listing_slug, n) AS counts FROM (
					SELECT listing_slug, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'IS' AND indexable GROUP BY 1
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

		// The directory committed; finish records the date before draining the outbox.
		return await finish("succeeded");
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		log(`Run ${runId} failed: ${message}`);
		await finish("failed", message).catch(() => {});
		throw error;
	}
}

/** The last successful Icelandic run, whose lists unchanged ones are compared with. */
async function previousIsRun(
	sql: Sql,
): Promise<{ id: number; files: Record<string, { sha256: string }> | null } | null> {
	const [row] = await sql<{ id: number; files: Record<string, { sha256: string }> | null }[]>`
		SELECT id, files FROM directory.etl_runs
		WHERE source = 'is' AND status = 'succeeded' AND stats ? 'sources'
		ORDER BY id DESC
		LIMIT 1
	`;
	return row ?? null;
}

/** A list's stats in the last successful run. */
async function previousSourceStats(sql: Sql, source: IsSourceId): Promise<SourceStats | null> {
	const [row] = await sql<{ stats: SourceStats }[]>`
		SELECT stats -> 'sources' -> ${source} AS stats FROM directory.etl_runs
		WHERE source = 'is' AND status = 'succeeded' AND stats -> 'sources' ? ${source}
		ORDER BY id DESC
		LIMIT 1
	`;
	return row?.stats ?? null;
}

/** `--approve=<id>`: the run must be a blocked Icelandic run that saw exactly the same lists. */
async function checkIsApproval(sql: Sql, runId: number | null, files: SourceFile[]) {
	if (runId === null) return false;
	const [blocked] = await sql<
		{ status: string; files: Record<string, { sha256: string }> | null }[]
	>`
		SELECT status, files FROM directory.etl_runs WHERE id = ${runId} AND source = 'is'
	`;
	if (!blocked) throw new Error(`--approve: run ${runId} is not an Icelandic run`);
	if (blocked.status !== "blocked") {
		throw new Error(`--approve: run ${runId} is ${blocked.status}, not blocked`);
	}
	const same =
		files.length === Object.keys(blocked.files ?? {}).length &&
		files.every((file) => blocked.files?.[file.key]?.sha256 === file.sha256);
	if (!same) throw new Error(`--approve: the files changed since run ${runId}; review again`);
	return true;
}

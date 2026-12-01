/**
 * `etl:dk`: weekly import of Denmark's pharmacies and their branches into the shared directory,
 * `country = 'DK'`, from the Danish Medicines Agency's list of the units that dispense
 * prescriptions ("Liste over receptekspederende enheder", Lægemiddelstyrelsen), reused under the
 * agency's permission to use and quote its content with the agency named as the source.
 *
 * the agency's page on pharmacies (for the list's current link and its date) -> the list (an
 * XLSX workbook, checksummed, retried) -> an unchanged list ends the run (exit 0, a cheap no-op)
 * -> guards (quarantine, floors, the edition's date, changes since the last success) -> places
 * (once: GeoNames' regions, municipalities, localities and postcodes) -> placing (each unit in the
 * municipality of its postcode, at its postcode's point) -> one merge transaction (sites,
 * pharmacies, activities, absences, suppressions, derived fields, read models, ANALYZE points as
 * in #90) -> circuit breakers on Denmark's own pages -> COMMIT -> drain the outbox.
 *
 * One source: when the page or the list cannot be fetched or read, the run fails (exit code 1)
 * and the pages stay as they are, `sourceErrors` saying why. A blocked run keeps its files and is
 * approved on those same files (`--approve=<id> --source-dir <dir>`, the directory the run
 * names).
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DK_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { DkOptions } from "./config";
import {
	checkBreakers,
	checkDkPlaces,
	checkDkSource,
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
	buildDkBatch,
	markDkMissing,
	mergeDkActivities,
	mergeDkPractitioners,
	mergeDkSites,
	stageDk,
} from "./merge-dk";
import { drainOutbox } from "./outbox";
import type { Logger, RunOutcome, RunStatus } from "./run-fr";
import { StepTimer, startMemorySampler } from "./run-fr";
import { editionOfTitle, listLink, parseDkList } from "./sources/dk/pharmacies";
import {
	buildDkPlacementIndex,
	fetchDkPlaceSources,
	importDkPlaces,
	loadDkLocator,
	readDkPlaceSources,
} from "./sources/dk/places";
import {
	DK_FILES,
	DK_SCHEME,
	DK_SITE_SOURCE,
	DK_SOURCE,
	type ParseResult,
} from "./sources/dk/types";
import { SuppressedLines, type SuppressedLinesSummary } from "./suppressions";

/** A size floor and ceiling of the workbook: outside them it is broken, not unusual. */
const FILE_BYTES = { min: 5_000, max: 20 * 1024 * 1024 };

const USER_AGENT = "apercura-etl (open data import; https://github.com/apercura-org/apercura)";

export type DkRunOutcome = RunOutcome & { sourceErrors: Record<string, string> };

type SourceStats = {
	lines: number;
	rows: number;
	people: number;
	quarantined: number;
	bytes: number;
	/** The day the edition is dated (`pr. 1. oktober 2026` → `2026-10-01`). */
	listDate: string | null;
	skipped: Record<string, number>;
	counters: ParseResult["counters"];
};

export async function runDk(options: DkOptions, log: Logger = console.log): Promise<DkRunOutcome> {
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

/**
 * The list's address and edition: from the agency's page (saved beside the list, so a blocked
 * run is approved on the same edition), or the address named in the options, dated by its page
 * still.
 */
async function findList(
	options: DkOptions,
	dir: string,
): Promise<{ url: string; title: string | null; listDate: string | null }> {
	const response = await fetch(options.pageUrl, {
		headers: { "user-agent": USER_AGENT },
		signal: AbortSignal.timeout(60_000),
	});
	if (!response.ok) throw new Error(`GET ${options.pageUrl} answered ${response.status}`);
	const html = await response.text();
	await writeFile(join(dir, DK_FILES.page), html);
	const link = listLink(html, options.pageUrl);
	if (options.listUrl) {
		return { url: options.listUrl, title: link?.title ?? null, listDate: link?.edition ?? null };
	}
	if (!link) throw new Error("the agency's page links to no list of receptekspederende enheder");
	return { url: link.url, title: link.title, listDate: link.edition };
}

/** The list and its edition: from `--source-dir` (its saved page dates it), or downloaded. */
async function sourceFile(
	options: DkOptions,
	workDir: string,
): Promise<{ file: SourceFile; title: string | null; listDate: string | null }> {
	if (options.sourceDir) {
		const dir = options.sourceDir;
		const html = await readFile(join(dir, DK_FILES.page), "utf8").catch(() => null);
		const link = html ? listLink(html, options.pageUrl) : null;
		return {
			file: await inspectLocalFile(DK_SOURCE, join(dir, DK_FILES.list), false),
			title: link?.title ?? null,
			listDate: link?.edition ?? null,
		};
	}
	const found = await findList(options, workDir);
	const file = await downloadFile({
		key: DK_SOURCE,
		url: found.url,
		path: join(workDir, DK_FILES.list),
		text: false,
	});
	// The workbook's own name dates it too ("… pr. 1. oktober 2026.xlsx"), when the page did not.
	const listDate = found.listDate ?? editionOfTitle(decodeURIComponent(file.resolvedUrl ?? ""));
	return { file, title: found.title, listDate };
}

async function runLocked(
	sql: Sql,
	options: DkOptions,
	log: Logger,
	peakRss: () => number,
): Promise<DkRunOutcome> {
	const [run] = await sql<{ id: number }[]>`
		INSERT INTO directory.etl_runs (source, status, scope, dry_run, approved_run_id)
		VALUES ('dk', 'running', ${JSON.stringify({ sources: [DK_SOURCE], asOf: options.today })}::text::jsonb,
			${options.dryRun}, ${options.approveRunId})
		RETURNING id
	`;
	if (!run) throw new Error("Could not create the etl_runs row");
	const runId = run.id;
	log(
		`Run ${runId}: Denmark, the Medicines Agency's pharmacies and branches as of ${options.today}${options.dryRun ? " (dry run)" : ""}`,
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
		(options.sourceDir ? null : await mkdtemp(join(tmpdir(), "apercura-etl-dk-")));

	const finish = async (status: RunStatus, error?: string): Promise<DkRunOutcome> => {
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
		if (createdWorkDir && workDir) {
			// A blocked run keeps its files: the page links one edition at a time, so only the same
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
		// 1. The list, found on the agency's page, or the files of `--source-dir`.
		let listDate: string | null;
		try {
			const found = await timer.run("fetch the list", () =>
				sourceFile(options, workDir ?? tmpdir()),
			);
			files = [found.file];
			listDate = found.listDate;
			stats.list = { title: found.title, listDate };
		} catch (error) {
			sourceErrors[DK_SOURCE] = `fetch: ${error instanceof Error ? error.message : String(error)}`;
			return await finish("failed", sourceErrors[DK_SOURCE]);
		}
		const [file] = files;
		if (!file) return await finish("failed", "the list could not be fetched");
		if (file.bytes < FILE_BYTES.min || file.bytes > FILE_BYTES.max) {
			sourceErrors[DK_SOURCE] =
				`fetch: ${file.bytes} bytes, outside ${FILE_BYTES.min}–${FILE_BYTES.max}`;
			return await finish("failed", sourceErrors[DK_SOURCE]);
		}
		log(
			`apoteker: ${file.bytes} bytes, sha256 ${file.sha256.slice(0, 12)}, list of ${listDate ?? "?"}`,
		);

		const previous = await previousDkRun(sql);
		if (
			previous?.files &&
			!options.force &&
			!options.dryRun &&
			options.approveRunId === null &&
			previous.files[file.key]?.sha256 === file.sha256
		) {
			log(`List unchanged since run ${previous.id}: nothing to do`);
			stats.unchangedSince = previous.id;
			stats.outbox = await drainOutbox(sql, {
				appUrl: options.appUrl,
				secret: options.revalidateSecret,
				log,
			});
			return await finish("skipped");
		}
		const approved = await checkDkApproval(sql, options.approveRunId, files);

		// 2. Places (once, or with `etl:places --country dk`).
		const [{ places } = { places: 0 }] = await sql<{ places: number }[]>`
			SELECT count(*)::integer AS places FROM directory.places WHERE country = 'DK'
		`;
		if (places === 0) {
			stats.places = await timer.run("import Danish places", async () =>
				importDkPlaces(
					sql,
					options.sourceDir
						? await readDkPlaceSources(options.sourceDir)
						: await fetchDkPlaceSources(workDir ?? tmpdir(), options.today, options.placesUrls),
					runId,
				),
			);
		}
		const locator = await loadDkLocator(sql);
		if (!locator) {
			sourceErrors[DK_SOURCE] = "places: no Danish locator (run etl:places --country dk)";
			return await finish("failed", sourceErrors[DK_SOURCE]);
		}

		// 3. Parse and check the list.
		let result: ParseResult;
		try {
			result = await timer.run("parse the list", async () =>
				parseDkList(await readFile(file.path)),
			);
		} catch (error) {
			sourceErrors[DK_SOURCE] = `parse: ${error instanceof Error ? error.message : String(error)}`;
			return await finish("failed", sourceErrors[DK_SOURCE]);
		}
		// Counted as the source holds them: a suppression never looks like a shrinking list.
		const rowCount = result.rows.length;
		// GDPR objections: the rows of a suppressed unit are dropped here, before anything is
		// staged, and so are quarantined samples that name one (#116).
		const suppressed = await SuppressedLines.load(sql, { country: "DK", idScheme: DK_SCHEME });
		result = {
			...result,
			rows: result.rows.filter(
				(row) => !suppressed.skip(DK_SOURCE, [row.nationalId], 0, 1, row.professionCode),
			),
			quarantined: result.quarantined.filter(
				(line) => !suppressed.skip(DK_SOURCE, [line.sample], 0, 1),
			),
		};
		const suppressedLines: Record<string, SuppressedLinesSummary[string] | null> = {
			[DK_SOURCE]: suppressed.summary().DK ?? null,
		};
		const current: SourceStats = {
			lines: result.lines,
			rows: rowCount,
			people: rowCount,
			quarantined: result.quarantined.length,
			bytes: file.bytes,
			listDate,
			skipped: result.skipped,
			counters: result.counters,
		};
		stats.sources = { [DK_SOURCE]: current };
		stats.quarantine = {
			samples: result.quarantined
				.slice(0, 20)
				.map((line) => ({ source: DK_SOURCE, lineNo: line.lineNo, reason: line.reason })),
		};
		stats.suppressedLines = suppressedLines;
		const before = await previousSourceStats(sql);
		const checks = checkDkSource(DK_SOURCE, current, before);
		guards.push(...checks);
		log(
			`apoteker: ${result.lines} units, ${rowCount} pharmacies and branches read (${JSON.stringify(result.counters.kinds)}), ${current.quarantined} quarantined, skipped ${JSON.stringify(result.skipped)}`,
		);
		const fileVerdict = verdict(checks, approved);
		if (!fileVerdict.ok) {
			const detail = fileVerdict.blocking.map((check) => `${check.name} (${check.detail})`);
			log(`Guards failed: ${detail.join("; ")}`);
			if (!fileVerdict.approvable) sourceErrors[DK_SOURCE] = `guards: ${detail.join("; ")}`;
			return await finish(fileVerdict.approvable ? "blocked" : "failed", "source guards failed");
		}

		// 4. Placing: each unit in the municipality of its postcode, else of its town.
		const batch = buildDkBatch(result, buildDkPlacementIndex(locator));
		stats.batch = {
			pharmacies: batch.people.length,
			sites: batch.sites.length,
			placement: batch.placement,
		};
		log(
			`placed: ${batch.placement.byPostcode} by their postcode, ${batch.placement.byTown} by their town, ${batch.placement.unplaced} left out`,
		);

		// 5. Merge, in one transaction.
		const ctx = {
			runId,
			country: "DK",
			professions: [...DK_DEFAULT_PROFESSIONS],
			department: null,
		};
		const merged = await sql.begin(async (tx) => {
			await syncTaxonomy(tx);
			const merge: Record<string, unknown> = {};
			merge.staged = await timer.run("stage", () => stageDk(tx, batch));
			const placeChecks = checkDkPlaces(batch.placement);
			const placeVerdict = verdict(placeChecks, approved);
			if (!placeVerdict.ok) {
				await tx.rollback();
				return { committed: false, merge, breakers: placeChecks, verdict: placeVerdict };
			}
			const sites = await timer.run("merge sites", () => mergeDkSites(tx));
			merge.sites = { inserted: sites.inserted, updated: sites.updated };
			merge.practitioners = await timer.run("merge pharmacies", () => mergeDkPractitioners(tx));
			merge.activities = await timer.run("merge activities", () => mergeDkActivities(tx));
			merge.absences = await markDkMissing(tx);
			merge.suppressions = await applySuppressions(tx, runId);
			// Statistics for what this transaction wrote, which autovacuum cannot see (#90).
			await timer.run("analyze merged tables", () => analyzeTables(tx, MERGED_TABLES));
			const derived = await timer.run("derived fields", () =>
				recomputeDerived(tx, ctx, [DK_SITE_SOURCE]),
			);
			merge.removedSites = derived.removedSites.length;
			merge.indexableChanged = derived.indexableChanged;
			await timer.run("analyze derived fields", () => analyzeTables(tx, DERIVED_TABLES));
			const examples = await unpublishedExamples(tx, "DK");
			const models = await timer.run("read models", () => refreshReadModels(tx, runId, "DK"));
			merge.readModels = models;
			merge.siteTags = await enqueueSiteTags(tx, runId, [...sites.ids, ...derived.removedSites]);
			await timer.run("analyze read models", () => analyzeTables(tx, READ_MODEL_TABLES));
			const orphans = await timer.run("orphan check", () => orphanedPages(tx, "DK"));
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
					(SELECT count(*) FROM directory.practitioners WHERE country = 'DK' AND status = 'active')::integer AS pharmacies,
					(SELECT count(*) FROM directory.practitioners WHERE country = 'DK' AND indexable)::integer AS indexable,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'DK' AND source = ${DK_SITE_SOURCE} AND removed_at IS NULL)::integer AS sites,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'DK' AND source = ${DK_SITE_SOURCE} AND removed_at IS NULL AND location IS NULL)::integer AS unlocated,
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'DK')::integer AS "listingPages",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'DK' AND indexable)::integer AS listings,
					(SELECT count(*) FROM directory.invalidation_outbox)::integer AS outbox
			`;
			const [byProfession] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(profession_code, n) AS counts FROM (
					SELECT profession_code, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'DK' AND status = 'active' GROUP BY 1
				) x
			`;
			const [byListing] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(listing_slug, n) AS counts FROM (
					SELECT listing_slug, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'DK' AND indexable GROUP BY 1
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

/** The last successful Danish run, whose list an unchanged one is compared with. */
async function previousDkRun(
	sql: Sql,
): Promise<{ id: number; files: Record<string, { sha256: string }> | null } | null> {
	const [row] = await sql<{ id: number; files: Record<string, { sha256: string }> | null }[]>`
		SELECT id, files FROM directory.etl_runs
		WHERE source = 'dk' AND status = 'succeeded' AND stats ? 'sources'
		ORDER BY id DESC
		LIMIT 1
	`;
	return row ?? null;
}

/** The source's stats in the last successful run. */
async function previousSourceStats(sql: Sql): Promise<SourceStats | null> {
	const [row] = await sql<{ stats: SourceStats }[]>`
		SELECT stats -> 'sources' -> ${DK_SOURCE} AS stats FROM directory.etl_runs
		WHERE source = 'dk' AND status = 'succeeded' AND stats -> 'sources' ? ${DK_SOURCE}
		ORDER BY id DESC
		LIMIT 1
	`;
	return row?.stats ?? null;
}

/** `--approve=<id>`: the run must be a blocked Danish run that saw exactly the same list. */
async function checkDkApproval(sql: Sql, runId: number | null, files: SourceFile[]) {
	if (runId === null) return false;
	const [blocked] = await sql<
		{ status: string; files: Record<string, { sha256: string }> | null }[]
	>`
		SELECT status, files FROM directory.etl_runs WHERE id = ${runId} AND source = 'dk'
	`;
	if (!blocked) throw new Error(`--approve: run ${runId} is not a Danish run`);
	if (blocked.status !== "blocked") {
		throw new Error(`--approve: run ${runId} is ${blocked.status}, not blocked`);
	}
	const same =
		files.length === Object.keys(blocked.files ?? {}).length &&
		files.every((file) => blocked.files?.[file.key]?.sha256 === file.sha256);
	if (!same) throw new Error(`--approve: the files changed since run ${runId}; review again`);
	return true;
}

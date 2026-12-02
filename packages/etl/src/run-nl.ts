/**
 * `etl:nl`: weekly import of the Netherlands' places of care into the shared directory,
 * `country = 'NL'`, from the Health and Youth Care Inspectorate's register of established
 * pharmacists (IGJ, CC0 1.0, renamed every week: its document page is read for the CSV), RIVM's
 * yearly list of hospital locations and its yearly map of GP out-of-hours posts (VZinfo.nl,
 * "Bron: VZinfo.nl, RIVM").
 *
 * download each list (checksummed, retried) -> an unchanged set of files ends the run (exit 0, a
 * cheap no-op) -> guards per list (quarantine, line and row floors, changes since the last
 * success) -> places (once: CBS's municipalities and provinces, PDOK's municipal centres) ->
 * locating (the BAG through PDOK's location server, cached in `directory.geocode_cache`) ->
 * placing -> one merge transaction (sites, places of care, activities, absences, suppressions,
 * derived fields, read models, ANALYZE points as in #90) -> circuit breakers on the Netherlands'
 * own pages -> COMMIT -> drain the outbox.
 *
 * A list that cannot be downloaded or read is left out of the run and keeps its rows: the run
 * imports the other, says so in `stats.sourceErrors`, and the command exits with code 3, as in the
 * other markets. The pharmacists' names and BIG numbers in the register are never read
 * (`sources/nl/apotheken.ts`).
 */
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NL_DEFAULT_PROFESSIONS } from "@apercura/core/taxonomy";
import type { NlOptions } from "./config";
import {
	checkBreakers,
	checkNlPlaces,
	checkNlSource,
	checkOrphans,
	type GuardCheck,
	verdict,
} from "./guards";
import { acquireImportLock, connect, type Sql } from "./lib/db";
import { downloadFile, inspectLocalFile, type SourceFile, USER_AGENT } from "./lib/files";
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
	buildNlBatch,
	markNlMissing,
	mergeNlActivities,
	mergeNlPractitioners,
	mergeNlSites,
	type NlKnownPlace,
	stageNl,
} from "./merge-nl";
import { drainOutbox } from "./outbox";
import type { Logger, RunOutcome, RunStatus } from "./run-fr";
import { StepTimer, startMemorySampler } from "./run-fr";
import { parsePharmacies, registerCsvUrl } from "./sources/nl/apotheken";
import { fetchOutOfHoursPosts, parseOutOfHoursPosts } from "./sources/nl/huisartsenposten";
import {
	fixtureLookup,
	locateAddresses,
	type NlLookup,
	type PdokDoc,
	pdokLookup,
} from "./sources/nl/locate";
import {
	fetchNlPlaceSources,
	importNlPlaces,
	loadNlPlaceIndex,
	readNlPlaceSources,
} from "./sources/nl/places";
import { NL_FILES, NL_SOURCES, type NlSourceId, type ParseResult } from "./sources/nl/types";
import { parseHospitals } from "./sources/nl/ziekenhuizen";
import { SuppressedLines, type SuppressedLinesSummary } from "./suppressions";

/** A size floor and ceiling of a file: outside them the file is broken, not unusual. */
const FILE_BYTES = { min: 200, max: 20 * 1024 * 1024 };

/** The location server's answers of an offline run, in `--source-dir`. */
export const NL_PDOK_FIXTURE = "pdok.json";

export type NlRunOutcome = RunOutcome & { sourceErrors: Record<string, string> };

type SourceStats = {
	lines: number;
	rows: number;
	people: number;
	quarantined: number;
	bytes: number;
	skipped: Record<string, number>;
	counters: ParseResult["counters"];
	/** The reference month RIVM's list gives (`2026-03`). */
	asOf?: string | null;
};

type PreviousNlRun = {
	id: number;
	files: Record<string, { sha256: string; bytes: number }> | null;
};

async function parse(
	source: NlSourceId,
	data: Buffer,
): Promise<ParseResult & { asOf?: string | null }> {
	if (source === "apotheken") return parsePharmacies(data);
	if (source === "huisartsenposten") return parseOutOfHoursPosts(data);
	return parseHospitals(data);
}

export async function runNl(options: NlOptions, log: Logger = console.log): Promise<NlRunOutcome> {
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

/** The register's CSV: the one named in the options, else the one its document page links to. */
async function apothekenUrl(options: NlOptions): Promise<string> {
	if (options.apothekenUrl) return options.apothekenUrl;
	const response = await fetch(options.apothekenPageUrl, {
		headers: { "user-agent": USER_AGENT },
		signal: AbortSignal.timeout(60_000),
	});
	if (!response.ok) throw new Error(`GET ${options.apothekenPageUrl} answered ${response.status}`);
	const url = registerCsvUrl(await response.text(), options.apothekenPageUrl);
	if (!url) throw new Error("the register's page links to no CSV file");
	return url;
}

/**
 * RIVM's map of the posts: its configuration, table and points, kept as one file at `path` and
 * checksummed as one. The file's URL is the configuration's.
 */
async function downloadPosts(configUrl: string, path: string): Promise<SourceFile> {
	const posts = await fetchOutOfHoursPosts(configUrl);
	await writeFile(path, `${JSON.stringify(posts)}\n`);
	const file = await inspectLocalFile("huisartsenposten", path, false);
	return { ...file, url: configUrl, resolvedUrl: configUrl, lastModified: null };
}

/**
 * The stored Dutch places of the other lists, with their point where it is an address's or a
 * postcode's: the posts are matched against them.
 */
async function knownNlPlaces(sql: Sql): Promise<NlKnownPlace[]> {
	return sql<NlKnownPlace[]>`
		SELECT DISTINCT ON (p.id) p.id_scheme AS "idScheme", p.national_id AS "nationalId",
			p.last_name AS name, s.place_id AS "placeId",
			CASE WHEN s.geo_precision IN ('address', 'street') THEN ST_X(s.location::geometry) END AS longitude,
			CASE WHEN s.geo_precision IN ('address', 'street') THEN ST_Y(s.location::geometry) END AS latitude
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
		WHERE p.country = 'NL' AND p.status = 'active' AND p.id_scheme <> 'NL-HAP'
			AND s.place_id IS NOT NULL
		ORDER BY p.id, a.id
	`;
}

/** How addresses are located: a fixture's answers, the live location server, or not at all. */
async function lookupOf(options: NlOptions): Promise<{ lookup: NlLookup | null; cached: boolean }> {
	if (options.sourceDir) {
		const path = join(options.sourceDir, NL_PDOK_FIXTURE);
		const exists = await access(path).then(
			() => true,
			() => false,
		);
		if (exists) {
			const docs = JSON.parse(await readFile(path, "utf8")) as PdokDoc[];
			return { lookup: fixtureLookup(docs), cached: false };
		}
	}
	if (options.offline) return { lookup: null, cached: false };
	return { lookup: pdokLookup(options.pdokUrl), cached: true };
}

async function runLocked(
	sql: Sql,
	options: NlOptions,
	log: Logger,
	peakRss: () => number,
): Promise<NlRunOutcome> {
	const [run] = await sql<{ id: number }[]>`
		INSERT INTO directory.etl_runs (source, status, scope, dry_run, approved_run_id)
		VALUES ('nl', 'running', ${JSON.stringify({ sources: options.sources })}::text::jsonb,
			${options.dryRun}, ${options.approveRunId})
		RETURNING id
	`;
	if (!run) throw new Error("Could not create the etl_runs row");
	const runId = run.id;
	log(
		`Run ${runId}: the Netherlands, IGJ's pharmacies, RIVM's hospital locations and GP out-of-hours posts (${options.sources.join(", ")})${options.dryRun ? " (dry run)" : ""}`,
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
		(options.sourceDir ? null : await mkdtemp(join(tmpdir(), "apercura-etl-nl-")));

	const finish = async (status: RunStatus, error?: string): Promise<NlRunOutcome> => {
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
					const path = join(workDir ?? tmpdir(), NL_FILES[key]);
					const file = options.sourceDir
						? await inspectLocalFile(key, join(options.sourceDir, NL_FILES[key]), false)
						: key === "huisartsenposten"
							? await downloadPosts(options.huisartsenpostenUrl, path)
							: await downloadFile({
									key,
									url: key === "apotheken" ? await apothekenUrl(options) : options.ziekenhuizenUrl,
									path,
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
		if (files.length === 0) return await finish("failed", "no Dutch list could be fetched");

		const previous = await previousNlRun(sql);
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
		const approved = await checkNlApproval(sql, options.approveRunId, files);

		// 2. Places (once, or with `etl:places --country nl`).
		const [{ places } = { places: 0 }] = await sql<{ places: number }[]>`
			SELECT count(*)::integer AS places FROM directory.places WHERE country = 'NL'
		`;
		if (places === 0) {
			stats.places = await timer.run("import Dutch places", async () =>
				importNlPlaces(
					sql,
					options.sourceDir
						? await readNlPlaceSources(options.sourceDir)
						: await fetchNlPlaceSources(
								{ table: options.placesTable, pdok: options.pdokUrl },
								workDir ?? tmpdir(),
							),
					runId,
				),
			);
		}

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
				let result: ParseResult & { asOf?: string | null };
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
				const kept: ParseResult["rows"] = [];
				let summary: SuppressedLinesSummary[string] | null = null;
				for (const scheme of NL_SOURCES[source].schemes) {
					const suppressed = await SuppressedLines.load(sql, { country: "NL", idScheme: scheme });
					kept.push(
						...result.rows.filter(
							(row) =>
								row.idScheme === scheme &&
								!suppressed.skip(source, [row.nationalId], 0, 1, row.professionCode),
						),
					);
					result.quarantined = result.quarantined.filter(
						(line) => !suppressed.skip(source, line.sample.split("|"), -1, -1),
					);
					summary = suppressed.summary().NL ?? summary;
				}
				result = { ...result, rows: kept };
				suppressedLines[source] = summary;
				const current: SourceStats = {
					lines: result.lines,
					rows: rowCount,
					people: rowCount,
					quarantined: result.quarantined.length,
					bytes: file.bytes,
					skipped: result.skipped,
					counters: result.counters,
					...(result.asOf !== undefined ? { asOf: result.asOf } : {}),
				};
				sourceStats[source] = current;
				for (const line of result.quarantined.slice(0, 20)) {
					quarantineSamples.push({ source, lineNo: line.lineNo, reason: line.reason });
				}
				const before = await previousSourceStats(sql, source);
				const checks = checkNlSource(source, current, before);
				const broken = checks.filter((check) => !check.ok && !check.approvable);
				guards.push(...checks);
				if (broken.length > 0) {
					sourceErrors[source] = `guards: ${broken.map((check) => check.detail).join("; ")}`;
					log(`${source}: left out of this run (${sourceErrors[source]})`);
					continue;
				}
				results.push(result);
				log(
					`${source}: ${result.lines} lines, ${rowCount} listed, ${current.quarantined} quarantined, skipped ${JSON.stringify(result.skipped)}, ${JSON.stringify(result.counters)}`,
				);
			}
		});
		stats.sources = sourceStats;
		stats.quarantine = { samples: quarantineSamples };
		stats.suppressedLines = suppressedLines;
		if (results.length === 0) return await finish("failed", "no Dutch list passed its checks");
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

		// 4. Locating (the BAG, through PDOK's location server) and placing.
		const { lookup, cached } = await lookupOf(options);
		const addresses = results.flatMap((result) => result.rows);
		const located = await timer.run("locate addresses", async () =>
			lookup
				? locateAddresses(addresses, lookup, cached ? sql : null, log)
				: { locations: new Map(), stats: null },
		);
		stats.locate = located.stats;
		const placeIndex = await loadNlPlaceIndex(sql);
		const loaded = results.map((result) => result.source);
		const siteSources = loaded.map((source) => NL_SOURCES[source].siteSource);
		// The posts are matched to the places the other lists give: this run's rows, and the stored
		// places of a list the run leaves out.
		const known = loaded.includes("huisartsenposten") ? await knownNlPlaces(sql) : [];
		const batch = buildNlBatch(results, located.locations, placeIndex, known);
		stats.batch = {
			facilities: batch.people.length,
			sites: batch.sites.length,
			placement: batch.placement,
			matching: batch.matching,
		};
		log(
			`placed: ${batch.placement.byAddress} by their BAG address, ${batch.placement.byTown} by their town, ${batch.placement.unplaced} left out; ${batch.placement.atAddress} at their address, ${batch.placement.atPostcode} at their postcode, ${batch.placement.atListPoint} at their list's point, ${batch.placement.centre} at their municipality's centre`,
		);
		if (loaded.includes("huisartsenposten")) {
			log(
				`posts: ${JSON.stringify(batch.placement.bySource.huisartsenposten)}, ${batch.matching.matched} matched to another list's place, ${batch.matching.ambiguous} ambiguous`,
			);
		}

		// 5. Merge, in one transaction.
		const ctx = {
			runId,
			country: "NL",
			professions: [...NL_DEFAULT_PROFESSIONS],
			department: null,
		};
		const merged = await sql.begin(async (tx) => {
			await syncTaxonomy(tx);
			const merge: Record<string, unknown> = {};
			merge.staged = await timer.run("stage", () => stageNl(tx, batch));
			const placeChecks = checkNlPlaces(batch.placement);
			const placeVerdict = verdict(placeChecks, approved);
			if (!placeVerdict.ok) {
				await tx.rollback();
				return { committed: false, merge, breakers: placeChecks, verdict: placeVerdict };
			}
			const sites = await timer.run("merge sites", () => mergeNlSites(tx));
			merge.sites = { inserted: sites.inserted, updated: sites.updated };
			merge.practitioners = await timer.run("merge places of care", () => mergeNlPractitioners(tx));
			merge.activities = await timer.run("merge activities", () => mergeNlActivities(tx, loaded));
			merge.absences = await markNlMissing(tx, loaded);
			merge.suppressions = await applySuppressions(tx, runId);
			// Statistics for what this transaction wrote, which autovacuum cannot see (#90).
			await timer.run("analyze merged tables", () => analyzeTables(tx, MERGED_TABLES));
			const derived = await timer.run("derived fields", () =>
				recomputeDerived(tx, ctx, siteSources),
			);
			merge.removedSites = derived.removedSites.length;
			merge.indexableChanged = derived.indexableChanged;
			await timer.run("analyze derived fields", () => analyzeTables(tx, DERIVED_TABLES));
			const examples = await unpublishedExamples(tx, "NL");
			const models = await timer.run("read models", () => refreshReadModels(tx, runId, "NL"));
			merge.readModels = models;
			merge.siteTags = await enqueueSiteTags(tx, runId, [...sites.ids, ...derived.removedSites]);
			await timer.run("analyze read models", () => analyzeTables(tx, READ_MODEL_TABLES));
			const orphans = await timer.run("orphan check", () => orphanedPages(tx, "NL"));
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
					(SELECT count(*) FROM directory.practitioners WHERE country = 'NL' AND status = 'active')::integer AS facilities,
					(SELECT count(*) FROM directory.practitioners WHERE country = 'NL' AND indexable)::integer AS indexable,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'NL' AND source LIKE 'nl-%' AND removed_at IS NULL)::integer AS sites,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'NL' AND source LIKE 'nl-%' AND removed_at IS NULL AND geo_source = 'centroid')::integer AS centroid,
					(SELECT count(*) FROM directory.sites WHERE country_code = 'NL' AND source LIKE 'nl-%' AND removed_at IS NULL AND geo_precision = 'address')::integer AS "atAddress",
					(SELECT count(*) FROM directory.sites WHERE country_code = 'NL' AND source LIKE 'nl-%' AND removed_at IS NULL AND geo_precision = 'street')::integer AS "atPostcode",
					(SELECT count(*) FROM directory.sites WHERE country_code = 'NL' AND source LIKE 'nl-%' AND removed_at IS NULL AND location IS NULL)::integer AS unlocated,
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'NL')::integer AS "listingPages",
					(SELECT count(*) FROM directory.landing_pages WHERE country = 'NL' AND indexable)::integer AS listings,
					(SELECT count(*) FROM directory.invalidation_outbox)::integer AS outbox
			`;
			const [byProfession] = await tx<{ counts: Record<string, number> | null }[]>`
				SELECT jsonb_object_agg(profession_code, n) AS counts FROM (
					SELECT profession_code, count(*)::integer AS n FROM directory.practitioners
					WHERE country = 'NL' AND status = 'active' GROUP BY 1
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
 * The last successful Dutch run (the files compared against), or null when it left a list out:
 * such a run never makes the next one skip.
 */
async function previousNlRun(sql: Sql): Promise<PreviousNlRun | null> {
	const [row] = await sql<(PreviousNlRun & { partial: boolean })[]>`
		SELECT id, files, stats ? 'sourceErrors' AS partial FROM directory.etl_runs
		WHERE source = 'nl' AND status = 'succeeded' AND stats ? 'sources'
		ORDER BY id DESC
		LIMIT 1
	`;
	return row && !row.partial ? { id: row.id, files: row.files } : null;
}

/** A list's stats in the last successful run that read it (it may have been left out since). */
async function previousSourceStats(sql: Sql, source: NlSourceId): Promise<SourceStats | null> {
	const [row] = await sql<{ stats: SourceStats }[]>`
		SELECT stats -> 'sources' -> ${source} AS stats FROM directory.etl_runs
		WHERE source = 'nl' AND status = 'succeeded' AND stats -> 'sources' ? ${source}
			AND NOT coalesce(stats -> 'sourceErrors' ? ${source}, false)
		ORDER BY id DESC
		LIMIT 1
	`;
	return row?.stats ?? null;
}

/** `--approve=<id>`: the run must be a blocked Dutch run that saw exactly the same files. */
async function checkNlApproval(sql: Sql, runId: number | null, files: SourceFile[]) {
	if (runId === null) return false;
	const [blocked] = await sql<
		{ status: string; files: Record<string, { sha256: string }> | null }[]
	>`
		SELECT status, files FROM directory.etl_runs WHERE id = ${runId} AND source = 'nl'
	`;
	if (!blocked) throw new Error(`--approve: run ${runId} is not a Dutch run`);
	if (blocked.status !== "blocked") {
		throw new Error(`--approve: run ${runId} is ${blocked.status}, not blocked`);
	}
	const same =
		files.length === Object.keys(blocked.files ?? {}).length &&
		files.every((file) => blocked.files?.[file.key]?.sha256 === file.sha256);
	if (!same) throw new Error(`--approve: the files changed since run ${runId}; review again`);
	return true;
}

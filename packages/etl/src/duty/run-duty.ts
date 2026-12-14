/**
 * `etl:duty`: the hourly refresh of the pharmacies on duty (`directory.pharmacy_duty`), one rota
 * (`DutySource`) after the other, under a lock of its own (`DUTY_LOCK_KEY`): never the imports'.
 *
 * per source: an `etl_runs` row (`duty-<id>`) -> fetch the files -> normalize the rows into slots
 * (those that start in the window: yesterday to two weeks ahead, in the rota's time zone) -> drop
 * the slots of a suppressed pharmacy -> match each slot to a pharmacy's page (its official number,
 * else its address in its place, keyed by the rota's `addressKey`; never a guess) and place it (a slot that cannot be placed is
 * left out) -> guards (rows quarantined, slots unplaced, an empty window, less than half the
 * stored slots) -> one transaction: the source's slots in the window replaced (only on the days
 * its files give, for a rota that publishes a day or two at a time: `replaces: "days"`), those
 * ended more than seven days ago deleted, the cache tags of the places whose slots changed queued -> finish
 * the run and drain the outbox.
 *
 * A file that cannot be fetched or read fails the run, and a guard blocks it: either way nothing
 * changes and the slots stored stay. The duty never touches a page, a site or a read model, so
 * the pages' circuit breakers never count it, and its tags never expire the sitemaps.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { instantToLocalDate, localToInstant, parseLocalDate } from "@apercura/core";
import { type DutyWindow, dutyRetentionCutoff, dutyWindow } from "@apercura/core/duty";
import { dutyCacheTag } from "@apercura/core/revalidation";
import { finishImportRun } from "../finish-import-run";
import { checkDutyFeed, type GuardCheck, verdict } from "../guards";
import { acquireDutyLock, connect, type Sql } from "../lib/db";
import type { Logger, RunOutcome, RunStatus } from "../run-fr";
import { StepTimer, startMemorySampler } from "../run-fr";
import { SuppressedLines } from "../suppressions";
import { buildDutyMatcher, type DutyMatch, loadDutyCandidates } from "./match";
import type { DutyQuarantined, DutySlotRow, DutySource } from "./types";

export type DutyOptions = {
	databaseUrl: string;
	dryRun: boolean;
	/** A blocked run whose volume guard to accept (same files only). */
	approveRunId: number | null;
	sources: DutySource[];
	/** Read the files from this directory (fixtures, offline runs) instead of downloading them. */
	sourceDir: string | null;
	offline: boolean;
	/** The local date (`YYYY-MM-DD`) the window is counted from, else today (fixtures, tests). */
	asOf: string | null;
	workDir: string | null;
	appUrl: string | null;
	revalidateSecret: string | null;
};

export type DutyRunOutcome = RunOutcome & {
	source: string;
	sourceErrors: Record<string, string>;
};

/** A slot ready to be stored. */
type DutyRow = {
	source_key: string;
	practitioner_id: number | null;
	place_id: number;
	name: string;
	address: string | null;
	phone_public: string | null;
	starts_at: string;
	ends_at: string;
	kind: string;
};

const ROW_COLUMNS = `source_key text, practitioner_id integer, place_id integer, name text,
	address text, phone_public text, starts_at timestamptz, ends_at timestamptz, kind text`;

/** Refreshes every source asked for, one after the other, under the duty's lock. */
export async function runDuty(
	options: DutyOptions,
	log: Logger = console.log,
): Promise<DutyRunOutcome[]> {
	const sql = connect(options.databaseUrl);
	const memory = startMemorySampler();
	try {
		const release = await acquireDutyLock(sql);
		if (!release) throw new Error("Another duty refresh is running (advisory lock is held)");
		try {
			const outcomes: DutyRunOutcome[] = [];
			for (const source of options.sources) {
				outcomes.push(await runDutySource(sql, source, options, log, memory.peak));
			}
			return outcomes;
		} finally {
			await release();
		}
	} finally {
		memory.stop();
		await sql.end();
	}
}

/** The exit code of a refresh: 1 when a source failed, else 2 when one was blocked, else 0. */
export function dutyExitCode(outcomes: readonly Pick<DutyRunOutcome, "status">[]): number {
	if (outcomes.some((outcome) => outcome.status === "failed")) return 1;
	if (outcomes.some((outcome) => outcome.status === "blocked")) return 2;
	return 0;
}

/** The instant the window is counted from: noon of `--as-of` in the rota's time zone, else now. */
function asOfInstant(asOf: string | null, timeZone: string): number {
	return asOf ? localToInstant(parseLocalDate(asOf), 12 * 60, timeZone) : Date.now();
}

async function runDutySource(
	sql: Sql,
	source: DutySource,
	options: DutyOptions,
	log: Logger,
	peakRss: () => number,
): Promise<DutyRunOutcome> {
	const asOf = asOfInstant(options.asOf, source.timeZone);
	const window = dutyWindow(asOf, source.timeZone);
	const scope = {
		source: source.id,
		asOf: options.asOf,
		window: { firstDay: window.firstDay, lastDay: window.lastDay },
	};
	const [run] = await sql<{ id: number }[]>`
		INSERT INTO directory.etl_runs (source, status, scope, dry_run, approved_run_id)
		VALUES (${source.runSource}, 'running', ${JSON.stringify(scope)}::text::jsonb,
			${options.dryRun}, ${options.approveRunId})
		RETURNING id
	`;
	if (!run) throw new Error("Could not create the etl_runs row");
	const runId = run.id;
	log(
		`Run ${runId}: pharmacies on duty, ${source.id}, ${window.firstDay} to ${window.lastDay}${options.dryRun ? " (dry run)" : ""}`,
	);

	const timer = new StepTimer(log);
	const started = performance.now();
	const fetchedAt = new Date();
	const stats: Record<string, unknown> = {};
	const guards: GuardCheck[] = [];
	const sourceErrors: Record<string, string> = {};
	let fileInfo: Record<string, unknown> = {};
	const createdWorkDir = !options.workDir && !options.sourceDir;
	const workDir =
		options.workDir ??
		(options.sourceDir ? tmpdir() : await mkdtemp(join(tmpdir(), "apercura-etl-duty-")));

	const finish = async (status: RunStatus, error?: string): Promise<DutyRunOutcome> => {
		stats.durationMs = Math.round(performance.now() - started);
		stats.steps = timer.durations;
		if (Object.keys(sourceErrors).length > 0) stats.sourceErrors = sourceErrors;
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
			// The duty dates no page: no `registry` tag every hour.
			registryTag: false,
		});
		if (createdWorkDir) await rm(workDir, { recursive: true, force: true });
		return { runId, status, stats, guards, source: source.id, sourceErrors };
	};

	try {
		// 1. The files.
		const fetched = await timer.run("fetch", () =>
			source.fetch(window, {
				offline: options.offline,
				sourceDir: options.sourceDir,
				workDir,
				env: process.env,
				log,
			}),
		);
		fileInfo = Object.fromEntries(
			fetched.files.map((file) => [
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
		Object.assign(sourceErrors, fetched.errors);
		if (Object.keys(sourceErrors).length > 0) {
			return await finish("failed", "a file of the rota could not be fetched or read");
		}

		// 2. Slots, without the pharmacies that objected (GDPR, #116).
		const normalized = source.normalize(fetched, window);
		let slots = normalized.slots;
		if (source.idScheme) {
			const suppressed = await SuppressedLines.load(sql, {
				country: source.country,
				idScheme: source.idScheme,
			});
			slots = slots.filter(
				(slot) => !(slot.officialId && suppressed.skip(slot.file, [slot.officialId], 0, 1)),
			);
			stats.suppressedLines = suppressed.summary()[source.country] ?? null;
		}

		// 3. Pages and places.
		const candidates = await loadDutyCandidates(sql, source);
		const match = buildDutyMatcher(
			candidates,
			source.idScheme,
			await source.placeResolver(sql),
			source.addressKey,
		);
		const matching: Record<DutyMatch["by"], number> = { id: 0, address: 0, ambiguous: 0, none: 0 };
		const quarantined: DutyQuarantined[] = [...normalized.quarantined];
		const skipped = { ...normalized.skipped };
		const rows: DutyRow[] = [];
		const keys = new Set<string>();
		const unplaced: DutyQuarantined[] = [];
		for (const slot of slots) {
			const found = match(slot);
			matching[found.by]++;
			if (found.placeId === null) {
				unplaced.push(quarantineOf(slot, "no place"));
				continue;
			}
			const key = `${slot.sourceKey}|${slot.startsAt}`;
			if (keys.has(key)) {
				skipped.duplicate = (skipped.duplicate ?? 0) + 1;
				continue;
			}
			keys.add(key);
			rows.push({
				source_key: slot.sourceKey,
				practitioner_id: found.practitionerId,
				place_id: found.placeId,
				name: slot.name,
				address: slot.address,
				phone_public: slot.phone,
				starts_at: new Date(slot.startsAt).toISOString(),
				ends_at: new Date(slot.endsAt).toISOString(),
				kind: slot.kind,
			});
		}
		const byReason: Record<string, number> = {};
		for (const line of [...quarantined, ...unplaced]) {
			byReason[line.reason] = (byReason[line.reason] ?? 0) + 1;
		}
		stats.lines = normalized.lines;
		stats.slots = rows.length;
		stats.skipped = skipped;
		stats.counters = normalized.counters;
		stats.matching = matching;
		stats.quarantine = {
			// Rows that cannot be read (every row of the files), slots that cannot be placed (the
			// window's only).
			count: quarantined.length + unplaced.length,
			unplaced: unplaced.length,
			byReason,
			// The line and its reason, never the row's text.
			samples: [...quarantined, ...unplaced]
				.slice(0, 20)
				.map((line) => ({ file: line.file, lineNo: line.lineNo, reason: line.reason })),
		};
		log(
			`${normalized.lines} rows, ${rows.length} slots in the window; pages by number ${matching.id}, by address ${matching.address}, ambiguous ${matching.ambiguous}, none ${matching.none}; ${quarantined.length + unplaced.length} quarantined ${JSON.stringify(byReason)}`,
		);

		// 4. Guards, then the slots replaced in one transaction: those that start in the window, or
		// on the days the rota gives (`replaces: "days"`).
		const range = replacedRange(source, window, rows);
		stats.replacedRange = {
			from: new Date(range.from).toISOString(),
			to: new Date(range.to).toISOString(),
		};
		const approved = await checkDutyApproval(sql, source, options.approveRunId, fetched.files);
		const result = await sql.begin(async (tx) => {
			const [stored] = await tx<{ n: number }[]>`
				SELECT count(*)::integer AS n FROM directory.pharmacy_duty
				WHERE source = ${source.id} AND starts_at >= ${new Date(range.from)}
					AND starts_at < ${new Date(range.to)}
			`;
			const checks = checkDutyFeed(
				source.id,
				{
					lines: normalized.lines,
					quarantined: quarantined.length,
					slots: rows.length,
					unplaced: unplaced.length,
				},
				stored?.n ?? 0,
			);
			const feedVerdict = verdict(checks, approved);
			const replaced: Record<string, unknown> = { stored: stored?.n ?? 0 };
			if (!feedVerdict.ok) {
				await tx.rollback();
				return { committed: false, checks, verdict: feedVerdict, replaced };
			}
			await tx.unsafe(`CREATE TEMP TABLE duty_new (${ROW_COLUMNS}) ON COMMIT DROP`);
			for (let index = 0; index < rows.length; index += 2_000) {
				await tx.unsafe(
					`INSERT INTO duty_new SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS r (${ROW_COLUMNS})`,
					[JSON.stringify(rows.slice(index, index + 2_000))],
				);
			}
			// The places whose slots change: what a page of theirs shows changes.
			const changed = await tx<{ place_id: number }[]>`
				WITH old AS (
					SELECT source_key, practitioner_id, place_id, name, address, phone_public, starts_at,
						ends_at, kind
					FROM directory.pharmacy_duty
					WHERE source = ${source.id} AND starts_at >= ${new Date(range.from)}
						AND starts_at < ${new Date(range.to)}
				),
				diff AS (
					(SELECT * FROM old EXCEPT SELECT * FROM duty_new)
					UNION ALL
					(SELECT * FROM duty_new EXCEPT SELECT * FROM old)
				)
				SELECT DISTINCT place_id FROM diff
			`;
			const deleted = await tx`
				DELETE FROM directory.pharmacy_duty
				WHERE source = ${source.id} AND starts_at >= ${new Date(range.from)}
					AND starts_at < ${new Date(range.to)}
			`;
			const inserted = await tx`
				INSERT INTO directory.pharmacy_duty (
					country, source, source_key, practitioner_id, place_id, name, address, phone_public,
					starts_at, ends_at, kind, fetched_at, run_id
				)
				SELECT ${source.country}, ${source.id}, source_key, practitioner_id, place_id, name,
					address, phone_public, starts_at, ends_at, kind, ${fetchedAt}, ${runId}
				FROM duty_new
			`;
			const purged = await tx`
				DELETE FROM directory.pharmacy_duty
				WHERE source = ${source.id} AND ends_at < ${new Date(dutyRetentionCutoff(asOf))}
			`;
			const places = changed.map((row) => row.place_id);
			let tags = 0;
			if (places.length > 0) {
				const departments = await tx<{ id: number }[]>`
					SELECT DISTINCT d.id FROM directory.places p
					JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
						AND d.code = p.department_code
					WHERE p.id = ANY (${places}::integer[]) AND d.id <> ALL (${places}::integer[])
				`;
				const queued = [
					dutyCacheTag(source.country),
					...[...places, ...departments.map((row) => row.id)].map((id) =>
						dutyCacheTag(source.country, id),
					),
				];
				const enqueued = await tx`
					INSERT INTO directory.invalidation_outbox (tag, run_id)
					SELECT unnest(${queued}::text[]), ${runId}
					ON CONFLICT (tag) DO NOTHING
				`;
				tags = enqueued.count;
			}
			Object.assign(replaced, {
				deleted: deleted.count,
				inserted: inserted.count,
				changedPlaces: places.length,
				purged: purged.count,
				tags,
			});
			if (options.dryRun) {
				await tx.rollback();
				return { committed: false, checks, verdict: feedVerdict, replaced };
			}
			return { committed: true, checks, verdict: feedVerdict, replaced };
		});
		guards.push(...result.checks);
		stats.replaced = result.replaced;

		if (!result.verdict.ok) {
			log(
				`Guards failed, the stored slots kept: ${result.verdict.blocking.map((check) => `${check.name} (${check.detail})`).join("; ")}`,
			);
			if (result.verdict.approvable) log(`Review run ${runId}, then rerun with --approve=${runId}`);
			return await finish("blocked", "duty guards failed");
		}
		log(`Slots: ${JSON.stringify(result.replaced)}`);
		if (!result.committed) {
			log("Dry run: rolled back");
			return await finish("dry_run");
		}
		return await finish("succeeded");
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		log(`Run ${runId} failed: ${message}`);
		await finish("failed", message).catch(() => {});
		throw error;
	}
}

/**
 * The period a run replaces the source's slots in: the window, or for a source that gives a few
 * days at a time (`replaces: "days"`) the local days its slots start on, from the first to the
 * last, within the window. Without a slot, the window (the slots guard holds such a run back).
 */
export function replacedRange(
	source: Pick<DutySource, "replaces" | "timeZone">,
	window: DutyWindow,
	rows: readonly { starts_at: string }[],
): { from: number; to: number } {
	if (source.replaces !== "days" || rows.length === 0) {
		return { from: window.from, to: window.to };
	}
	let first: string | null = null;
	let last: string | null = null;
	for (const row of rows) {
		const day = instantToLocalDate(Date.parse(row.starts_at), source.timeZone).toString();
		if (first === null || day < first) first = day;
		if (last === null || day > last) last = day;
	}
	const from = localToInstant(parseLocalDate(first ?? window.firstDay), 0, source.timeZone);
	const to = localToInstant(
		parseLocalDate(last ?? window.lastDay).add({ days: 1 }),
		0,
		source.timeZone,
	);
	return { from: Math.max(from, window.from), to: Math.min(to, window.to) };
}

const quarantineOf = (slot: DutySlotRow, reason: string): DutyQuarantined => ({
	file: slot.file,
	lineNo: slot.lineNo,
	reason,
	sample: (slot.officialId ?? "").slice(0, 16),
});

/**
 * `--approve=<id>`: when it names a blocked run of this source that read exactly the same files,
 * its approvable guard (the volume) is accepted. A run of another source approves nothing here.
 */
async function checkDutyApproval(
	sql: Sql,
	source: DutySource,
	runId: number | null,
	files: readonly { key: string; sha256: string }[],
): Promise<boolean> {
	if (runId === null) return false;
	const [blocked] = await sql<
		{ source: string; status: string; files: Record<string, { sha256: string }> | null }[]
	>`
		SELECT source, status, files FROM directory.etl_runs WHERE id = ${runId}
	`;
	if (!blocked) throw new Error(`--approve: run ${runId} does not exist`);
	if (blocked.source !== source.runSource) return false;
	if (blocked.status !== "blocked") {
		throw new Error(`--approve: run ${runId} is ${blocked.status}, not blocked`);
	}
	const same =
		files.length === Object.keys(blocked.files ?? {}).length &&
		files.every((file) => blocked.files?.[file.key]?.sha256 === file.sha256);
	if (!same) throw new Error(`--approve: the files changed since run ${runId}; review again`);
	return true;
}

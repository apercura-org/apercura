import { REGISTRY_CACHE_TAG } from "@apercura/core/revalidation";
import type { GuardCheck } from "./guards";
import type { Sql } from "./lib/db";
import { drainOutbox } from "./outbox";
import type { Logger, RunStatus } from "./run-fr";

type FinishedRun = {
	runId: number;
	status: RunStatus;
	fileInfo: Record<string, unknown>;
	stats: Record<string, unknown>;
	guards: GuardCheck[];
	error?: string;
	peakRss: number;
	appUrl: string | null;
	secret: string | null;
	log: Logger;
	/**
	 * Whether a checked run queues the `registry` tag (the import and check dates the pages print).
	 * False for the on-duty pharmacies' hourly refresh, which dates no page.
	 */
	registryTag?: boolean;
};

/**
 * Records the run and queues its date's invalidation atomically, then sends the outbox.
 * The app must be able to read the new finished_at when it receives the tag, even when
 * a successful import didn't change a single directory page. A skipped check advances
 * checkedAt, not importedAt. Rolled-back runs advance neither.
 */
export async function finishImportRun(sql: Sql, run: FinishedRun): Promise<void> {
	const checked = run.status === "succeeded" || run.status === "skipped";
	await sql.begin(async (tx) => {
		await tx`
			UPDATE directory.etl_runs SET
				status = ${run.status},
				files = ${JSON.stringify(run.fileInfo)}::text::jsonb,
				stats = ${JSON.stringify(run.stats)}::text::jsonb,
				guards = ${JSON.stringify(run.guards)}::text::jsonb,
				error = ${run.error ?? null},
				peak_rss_bytes = ${run.peakRss},
				finished_at = now()
			WHERE id = ${run.runId}
		`;
		if (checked && run.registryTag !== false) {
			await tx`
				INSERT INTO directory.invalidation_outbox (tag, run_id)
				VALUES (${REGISTRY_CACHE_TAG}, ${run.runId})
				ON CONFLICT (tag) DO NOTHING
			`;
		}
	});
	if (!checked) return;
	// A failure to deliver cache tags cannot change the outcome of an already committed import.
	// The outbox remains queued for a later run.
	try {
		run.stats.outbox = await drainOutbox(sql, run);
		await sql`
			UPDATE directory.etl_runs SET stats = ${JSON.stringify(run.stats)}::text::jsonb
			WHERE id = ${run.runId}
		`;
	} catch (error) {
		run.log(`Could not finish cache revalidation: ${String(error)}`);
	}
}

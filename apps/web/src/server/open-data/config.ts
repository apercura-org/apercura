import type { OpenDataFileName } from "@apercura/core/open-data";

/** Limits of the open data editions, kept together for the tests and docs/open-data.md. */
export const OPEN_DATA_LIMITS = {
	/** Rows read from the database at a time. */
	batch: 1_000,
	/** After a failed or interrupted run, the edition is tried again this much later. */
	retryHours: 6,
} as const;

/** Whether the directory's files are written and served (FEATURE_OPEN_DATA, off by default). */
export function openDataEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.FEATURE_OPEN_DATA === "true" || env.FEATURE_OPEN_DATA === "1";
}

/** Where a file of an edition is stored. France is the only market with files. */
export const openDataKey = (edition: string, file: OpenDataFileName) =>
	`open-data/fr/${edition}/${file}`;

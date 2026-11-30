import { dsnFromString } from "@sentry/core";

/*
 * Error tracking is off unless SENTRY_DSN is set: no SDK started, no browser reporter served,
 * no request sent anywhere. The DSN is a project's address on a self-hosted Bugsink (or any
 * server that speaks Sentry's protocol): docs/monitoring.md.
 */

export interface MonitoringConfig {
	dsn: string;
	/** `production` unless SENTRY_ENVIRONMENT says otherwise (`staging`). */
	environment: string;
	/** The commit the build comes from: SENTRY_RELEASE, else SOURCE_COMMIT (the image's). */
	release: string | undefined;
	/** Share of requests traced, 0 (the default: errors only) to 1. */
	tracesSampleRate: number;
	/** Whether the pages report their own errors through /api/monitoring/error. */
	browserErrors: boolean;
}

type Env = Record<string, string | undefined>;

const flag = (value: string | undefined, fallback: boolean) =>
	value === undefined || value.trim() === ""
		? fallback
		: ["true", "1"].includes(value.trim().toLowerCase());

/** A sample rate between 0 and 1; anything else is 0. */
export function sampleRate(value: string | undefined): number {
	const rate = Number(value ?? "");
	return Number.isFinite(rate) && rate > 0 && rate <= 1 ? rate : 0;
}

/** The configuration, or null when error tracking is off (no DSN, or one that cannot be read). */
export function monitoringConfig(env: Env = process.env): MonitoringConfig | null {
	const dsn = env.SENTRY_DSN?.trim();
	const components = dsn ? dsnFromString(dsn) : undefined;
	if (!dsn || !components || !["http", "https"].includes(components.protocol)) return null;
	if (!/^\d+$/.test(components.projectId)) return null;
	const release = (env.SENTRY_RELEASE || env.SOURCE_COMMIT)?.trim();
	return {
		dsn,
		environment: env.SENTRY_ENVIRONMENT?.trim() || "production",
		release: release && /^[\w.@+-]{1,200}$/.test(release) ? release : undefined,
		tracesSampleRate: sampleRate(env.SENTRY_TRACES_SAMPLE_RATE),
		browserErrors: flag(env.SENTRY_BROWSER_ERRORS, true),
	};
}

import { type Locale, marketOf } from "~/i18n/locales";
import type { RateLimitRule } from "~/server/rate-limit";

/** Limits of the alerts, kept together so the tests and docs/new-patient-alerts.md read the same numbers. */
export const ALERT_LIMITS = {
	/** Requests, per client IP (per /64 in IPv6). */
	asksPerIp: { max: 5, windowSeconds: 600 } satisfies RateLimitRule,
	/** Requests, hence first emails, per address. */
	asksPerAddress: { max: 3, windowSeconds: 3_600 } satisfies RateLimitRule,
	/** People the job writes to in one run; the next one takes the rest. */
	messagesPerRun: 500,
	/** Failures in a row after which a run stops: the mail server is down, not an address. */
	failuresPerRun: 3,
	/** Pages one message names; a search link gives the others. */
	pagesPerMessage: 20,
} as const;

/**
 * Whether people may ask to be told who takes new patients (FEATURE_NEW_PATIENT_ALERTS, off by
 * default). Without the encryption and index keys no address could be kept: off too. The clean-up
 * does not ask, so an address is always erased in time.
 */
export function newPatientAlertsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	const on = env.FEATURE_NEW_PATIENT_ALERTS;
	return (
		(on === "true" || on === "1") &&
		Boolean(env.ENCRYPTION_KEYS && env.ENCRYPTION_ACTIVE_KEY && env.BLIND_INDEX_KEY)
	);
}

/** The same on the pages of a locale: France's only. */
export const newPatientAlertsOffered = (locale: Locale): boolean =>
	marketOf(locale) === "FR" && newPatientAlertsEnabled();

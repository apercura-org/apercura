import { COUNTRY_ADAPTERS } from "@apercura/core/country";
import { calendars, practitioners } from "@apercura/db/schema";
import { inArray, type SQL, sql } from "drizzle-orm";
import { type Locale, marketOf } from "~/i18n/locales";
import type { RateLimitRule } from "~/server/rate-limit";
import { structuresEnabled } from "~/server/structures/config";

/**
 * The markets whose practitioners can be booked online (the country adapters' `features.booking`):
 * France. Austria lists its doctors without booking (docs/adr/0002-multi-country.md), so a
 * calendar of an Austrian practitioner is never offered, even if one were opened.
 */
export const BOOKING_COUNTRIES: readonly string[] = Object.values(COUNTRY_ADAPTERS).flatMap(
	(adapter) => (adapter?.features.booking ? [adapter.code] : []),
);

/** Condition on `care.calendars`: its practitioner belongs to a market with online booking. */
export function inBookingMarket(): SQL {
	return sql`${calendars.practitionerId} IN (SELECT ${practitioners.id} FROM ${practitioners} WHERE ${inArray(practitioners.country, [...BOOKING_COUNTRIES])})`;
}

/**
 * Condition on `care.calendars`: not an agenda a structure runs while FEATURE_STRUCTURES is off.
 * Nobody could answer its patients then (the structure's pages and procedures are closed), so it
 * takes no booking. Undefined, so absent from the query, while the feature is on.
 */
export function runnable(): SQL | undefined {
	return structuresEnabled()
		? undefined
		: sql`NOT EXISTS (SELECT 1 FROM care.structure_agendas hosted WHERE hosted.calendar_id = ${calendars.id})`;
}

/** Booking limits (plan §9). Kept together so tests and docs read the same numbers. */
export const BOOKING_LIMITS = {
	/** `booking.slots` and `booking.options`, per client IP. */
	slotsPerIp: { max: 120, windowSeconds: 60 } satisfies RateLimitRule,
	/** `booking.challenge`, per client IP. */
	challengesPerIp: { max: 30, windowSeconds: 60 } satisfies RateLimitRule,
	/** `booking.hold`, per client IP (per /64 in IPv6). */
	holdsPerIp: { max: 5, windowSeconds: 600 } satisfies RateLimitRule,
	/** `booking.hold`, per email blind index. */
	holdsPerEmail: { max: 3, windowSeconds: 3600 } satisfies RateLimitRule,
	/** `booking.verify` calls, per client IP (codes also have 5 attempts each hold). */
	verifiesPerIp: { max: 30, windowSeconds: 600 } satisfies RateLimitRule,
	/** `booking.manage.*`, per client IP. */
	managePerIp: { max: 30, windowSeconds: 3600 } satisfies RateLimitRule,
	/** Live holds a single practitioner may have at once. */
	liveHoldsPerPractitioner: 20,
	/** Active future appointments one email may have in one calendar. */
	activePerEmailPerCalendar: 3,
	/** Wrong codes before the hold is dropped. */
	codeAttempts: 5,
	/** Code emails per hold (the first one included). */
	codeSends: 3,
	/** Minimal delay between two code emails. */
	resendIntervalMs: 60_000,
	/** How long a code stays valid (greylisting delays some emails). */
	codeValidityMs: 30 * 60_000,
	/** Alternatives offered when a slot was just taken. */
	alternatives: 3,
	/** Longest agenda range staff may list at once. */
	agendaMaxDays: 42,
	/** `agenda.list` calls (each one decrypts and audits), per signed-in person. */
	agendaListsPerUser: { max: 120, windowSeconds: 60 } satisfies RateLimitRule,
	/** Reads of one private calendar feed (`/api/ics/{token}`), per token. */
	feedReadsPerToken: { max: 60, windowSeconds: 3600 } satisfies RateLimitRule,
	/** `booking.waitlist.join`, per client IP and per address: the limits of a hold. */
	waitlistJoinsPerIp: { max: 5, windowSeconds: 600 } satisfies RateLimitRule,
	waitlistJoinsPerEmail: { max: 3, windowSeconds: 3600 } satisfies RateLimitRule,
	/** People one calendar's waiting list may hold. */
	waitlistPerCalendar: 1_000,
	/** Latest useful date a person may give, in days from today. */
	waitlistMaxDays: 180,
	/** Messages one patient may write to one practice, whatever the appointment. */
	messagesPerPatient: { max: 10, windowSeconds: 3600 } satisfies RateLimitRule,
	/** Threads of the practice's list before "show more". */
	messageThreadsPage: 20,
	/** Invitations one practice may send in a day. */
	invitationsPerOrganization: { max: 20, windowSeconds: 86_400 } satisfies RateLimitRule,
} as const;

/** Whether online booking is enabled (FEATURE_BOOKING). */
export function bookingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.FEATURE_BOOKING === "true" || env.FEATURE_BOOKING === "1";
}

/**
 * Whether the waiting list is offered (FEATURE_WAITLIST, off by default): part of online booking,
 * so never without it. The clean-up does not ask: an entry ends and is erased with the flag off.
 */
export function waitlistEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return bookingEnabled(env) && (env.FEATURE_WAITLIST === "true" || env.FEATURE_WAITLIST === "1");
}

/**
 * Whether a practice and its patients may write to each other about an appointment
 * (FEATURE_PATIENT_MESSAGES, off by default): part of online booking, so never without it. The
 * erasure does not ask: messages leave with their appointment with the flag off.
 */
export function patientMessagesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return (
		bookingEnabled(env) &&
		(env.FEATURE_PATIENT_MESSAGES === "true" || env.FEATURE_PATIENT_MESSAGES === "1")
	);
}

/** Whether a locale's practitioner space has their page: the markets with online booking. */
export function patientMessagesOffered(
	locale: Locale,
	env: NodeJS.ProcessEnv = process.env,
): boolean {
	return patientMessagesEnabled(env) && BOOKING_COUNTRIES.includes(marketOf(locale));
}

/**
 * Whether travel times from the distance and the day's round are offered (FEATURE_HOME_ROUNDS, off
 * by default): part of online booking, so never without it. Off, every practice is back to the
 * fixed travel time, which its appointments hold anyway.
 */
export function homeRoundsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	return (
		bookingEnabled(env) && (env.FEATURE_HOME_ROUNDS === "true" || env.FEATURE_HOME_ROUNDS === "1")
	);
}

/** Name of the cookie behind "one live hold per browser". */
export const BROWSER_COOKIE = "apercura_booking";

import { type Locale, marketOf } from "~/i18n/locales";
import type { RateLimitRule } from "~/server/rate-limit";

type Env = Record<string, string | undefined>;

/**
 * The market whose territories have a page: the departments, the intercommunal bodies and the CPTS
 * are France's, and so are the openings and the replacements their pages print.
 */
export const TERRITORY_COUNTRY = "FR";

/**
 * The role of a territory's members in its organization. It is none of the practices' roles
 * (`ORGANIZATION_ROLES`), which grant everything by name: it opens no agenda, no page of a
 * practitioner and no team, whatever those roles become.
 */
export const TERRITORY_ROLE = "territory";

/** Whether territories have pages (FEATURE_TERRITORIES, off by default). */
export function territoriesEnabled(env: Env = process.env): boolean {
	return env.FEATURE_TERRITORIES === "true" || env.FEATURE_TERRITORIES === "1";
}

/** Whether a locale has them: France and its interface translations. */
export function territoriesOffered(locale: Locale, env: Env = process.env): boolean {
	return territoriesEnabled(env) && marketOf(locale) === TERRITORY_COUNTRY;
}

export const TERRITORY_SETTINGS = {
	/** Texts one territory may send to the administrators: each one is read by a person. */
	submissions: { max: 10, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Logos one territory may send. */
	logos: { max: 20, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Weeks of figures, the current one included. */
	weeks: 12,
	/** Ranges of days printed for the open replacements. */
	missionDates: 30,
} as const;

import { type Locale, marketOf } from "~/i18n/locales";
import type { RateLimitRule } from "~/server/rate-limit";

type Env = Record<string, string | undefined>;

/**
 * The market whose pages print announcements: their texts, the templates and the rules the editor
 * recalls (no advertising, no medical advice) are France's first.
 */
export const ANNOUNCEMENTS_COUNTRY = "FR" as const;

/** Changes to a practice's announcements (save or delete), per organization. */
export const ANNOUNCEMENT_EDIT_LIMIT: RateLimitRule = { max: 30, windowSeconds: 3_600 };

/** Whether owners may post announcements (FEATURE_ANNOUNCEMENTS, off by default). */
export function announcementsEnabled(env: Env = process.env): boolean {
	return env.FEATURE_ANNOUNCEMENTS === "true" || env.FEATURE_ANNOUNCEMENTS === "1";
}

/** Whether the pages of a practitioner of `country` print them. */
export const announcementsShown = (country: string, env: Env = process.env): boolean =>
	announcementsEnabled(env) && country === ANNOUNCEMENTS_COUNTRY;

/** Whether a locale's practitioner space offers the editor: France and its interface translations. */
export const announcementsOffered = (locale: Locale, env: Env = process.env): boolean =>
	announcementsEnabled(env) && marketOf(locale) === ANNOUNCEMENTS_COUNTRY;

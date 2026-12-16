import { type Locale, marketOf } from "~/i18n/locales";
import type { RateLimitRule } from "~/server/rate-limit";

type Env = Record<string, string | undefined>;

/** The market whose structures have a page of their own to manage: France's, from FINESS+. */
export const STRUCTURE_COUNTRY = "FR";

/**
 * Whether the health centres and the maisons de santé may claim and manage their page
 * (FEATURE_STRUCTURES, off by default). The cleanup never asks: closing an account, a page or a
 * link works with the feature off.
 */
export function structuresEnabled(env: Env = process.env): boolean {
	return env.FEATURE_STRUCTURES === "true" || env.FEATURE_STRUCTURES === "1";
}

/** Whether a locale's practitioner space offers it: France and its interface translations. */
export function structuresOffered(locale: Locale, env: Env = process.env): boolean {
	return structuresEnabled(env) && marketOf(locale) === STRUCTURE_COUNTRY;
}

export const STRUCTURE_LIMITS = {
	/** Professionals one structure may invite. */
	invitationsPerStructure: { max: 50, windowSeconds: 86_400 } satisfies RateLimitRule,
	/** Professionals of one structure, whatever they answered. */
	professionals: 300,
} as const;

/**
 * How long an invitation without an answer waits, and how long a practitioner who refused or left
 * is not asked again by the same structure. Then the row is deleted (`jobs:tick retention`).
 */
export const STRUCTURE_LINK_DAYS = 90;

import { parsePracticeSiteDomain } from "@apercura/core/practice-site";
import { LOCALE_PREFIXES, LOCALES, type Locale, marketOf } from "~/i18n/locales";
import { siteOrigin } from "~/lib/site-url";

type Env = Record<string, string | undefined>;

/**
 * The market whose practitioners can publish a site. The legal notice a site must carry, its SIRET
 * and the rules its editor recalls are France's: another market needs its own texts first.
 */
export const PRACTICE_SITE_COUNTRY = "FR" as const;

/** Every site speaks the language of its market, whatever the language its owner reads here. */
export const PRACTICE_SITE_LOCALE = "fr" satisfies Locale;

/** Whether practitioners can publish a site (FEATURE_PRACTICE_SITES, off by default). */
export function practiceSitesEnabled(env: Env = process.env): boolean {
	return env.FEATURE_PRACTICE_SITES === "true" || env.FEATURE_PRACTICE_SITES === "1";
}

/** Whether a locale's practitioner space offers them: France and its interface translations. */
export function practiceSitesOffered(locale: Locale, env: Env = process.env): boolean {
	return practiceSitesEnabled(env) && marketOf(locale) === PRACTICE_SITE_COUNTRY;
}

/** The domain the sites are served under (PRACTICE_SITE_DOMAIN), or null: by path only. */
export const practiceSiteDomain = (env: Env = process.env): string | null =>
	parsePracticeSiteDomain(env.PRACTICE_SITE_DOMAIN);

/**
 * The public address of a site: its own host when the instance has a domain for the sites (with
 * the scheme and the port of APP_URL), else `/site/{slug}`.
 */
export function practiceSiteUrl(slug: string, env: Env = process.env): string {
	const origin = siteOrigin();
	const domain = practiceSiteDomain(env);
	if (!domain) return `${origin}/site/${slug}`;
	const { protocol, port } = new URL(origin);
	return `${protocol}//${slug}.${domain}${port ? `:${port}` : ""}/`;
}

const EDITOR = /^\/pro\/site(?:\/|$)/;

/**
 * The locale of a `/pro/site` page that this deployment or this market does not have, else null.
 * The proxy asks before the page starts streaming, as for the notifications.
 */
export function hiddenPracticeSitePage(pathname: string, env: Env = process.env): Locale | null {
	const locale = LOCALES.find((candidate) => pathname.startsWith(`${LOCALE_PREFIXES[candidate]}/`));
	if (!locale || !EDITOR.test(pathname.slice(LOCALE_PREFIXES[locale].length))) return null;
	return practiceSitesOffered(locale, env) ? null : locale;
}

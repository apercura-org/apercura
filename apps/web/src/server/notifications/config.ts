import { COUNTRY_ADAPTERS } from "@apercura/core/country";
import { LOCALE_PREFIXES, LOCALES, type Locale, marketOf } from "~/i18n/locales";

type Env = Record<string, string | undefined>;

/** Key pair that identifies this server to the push services (RFC 8292). */
export interface VapidKeys {
	/** Uncompressed P-256 point, base64url. Given to the browsers that subscribe. */
	publicKey: string;
	/** Private scalar, base64url. */
	privateKey: string;
	/** Who runs the server: a `mailto:` or `https:` contact the push services can reach. */
	subject: string;
}

/** Whether the practitioner space has notifications (FEATURE_NOTIFICATIONS, off by default). */
export function notificationsEnabled(env: Env = process.env): boolean {
	return env.FEATURE_NOTIFICATIONS === "true" || env.FEATURE_NOTIFICATIONS === "1";
}

/** The VAPID keys when all three variables are set; null turns Web Push off, and only it. */
export function vapidKeys(env: Env = process.env): VapidKeys | null {
	const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
	return VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
		? { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT }
		: null;
}

/**
 * Whether a locale's practitioner space shows them: the markets with online booking (France and
 * its interface translations), whose practitioner space is the one in use. The other markets'
 * texts are not written.
 */
export function notificationsOffered(locale: Locale, env: Env = process.env): boolean {
	const market = COUNTRY_ADAPTERS[marketOf(locale)];
	return notificationsEnabled(env) && market?.features.booking === true;
}

const PAGES = /^\/pro\/notifications(?:\/|$)/;

/**
 * The locale of a notifications page that this deployment or this market does not have, else
 * null. The proxy asks before the page starts streaming: a page read per request can no longer
 * answer a 404 once its shell is sent.
 */
export function hiddenNotificationsPage(pathname: string, env: Env = process.env): Locale | null {
	const locale = LOCALES.find((candidate) => pathname.startsWith(`${LOCALE_PREFIXES[candidate]}/`));
	if (!locale || !PAGES.test(pathname.slice(LOCALE_PREFIXES[locale].length))) return null;
	return notificationsOffered(locale, env) ? null : locale;
}

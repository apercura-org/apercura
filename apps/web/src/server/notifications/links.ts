import type { Locale } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";
import { siteOrigin } from "~/lib/site-url";
import { type UnsubscribeTarget, unsubscribeToken } from "./unsubscribe";

/** Anchor of the settings on the notifications page. */
export const SETTINGS_ANCHOR = "reglages";

/** Address of a notification's page in a locale: the practitioner space's paths are shared. */
export function notificationHref(locale: Locale, path: string): string {
	return `${localePath(locale, "/")}${path}`;
}

/** The page that asks before stopping a topic's emails. */
export function unsubscribePage(locale: Locale, token: string): string {
	return `${localePath(locale, "/pro/notifications/desabonnement")}?${new URLSearchParams({ token })}`;
}

/** Where its button, and mail clients, post. */
export function unsubscribeAction(locale: Locale, token: string): string {
	return `/api/notifications/unsubscribe?${new URLSearchParams({ locale, token })}`;
}

/** The links of a notification email, absolute. */
export function emailLinks(locale: Locale, target: UnsubscribeTarget) {
	const origin = siteOrigin();
	const page = `${origin}${localePath(locale, "/pro/notifications")}`;
	const token = unsubscribeToken(target);
	return {
		page,
		preferences: `${page}#${SETTINGS_ANCHOR}`,
		/** For a person: a page with a button. */
		unsubscribe: `${origin}${unsubscribePage(locale, token)}`,
		/** For a mail client (RFC 8058): the address it posts to on its own. */
		oneClick: `${origin}${unsubscribeAction(locale, token)}`,
	};
}

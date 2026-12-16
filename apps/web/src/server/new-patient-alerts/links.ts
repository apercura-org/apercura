import type { Locale } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";

/** The page where an address sees, confirms, changes and stops what it asked; `done` is what it just did. */
export function alertsPage(locale: Locale, token: string, done?: string): string {
	const query = new URLSearchParams({ token, ...(done ? { fait: done } : {}) });
	return `${localePath(locale, "/alerte-nouveaux-patients/gerer")}?${query}`;
}

/** Where its buttons, and mail clients, post. */
export function alertsAction(locale: Locale, token: string): string {
	return `/api/new-patient-alerts?${new URLSearchParams({ locale, token })}`;
}

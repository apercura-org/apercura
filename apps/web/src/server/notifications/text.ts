import { createTranslator } from "next-intl";
import type { z } from "zod";
import { messagesFor } from "~/i18n/catalogs";
import { type Locale, marketLocaleFor, toLocale } from "~/i18n/locales";
import { slotParts, slotTime } from "~/lib/slot-format";
import { isNotificationKind, NOTIFICATION_KINDS, type NotificationKind } from "./kinds";

export interface NotificationText {
	title: string;
	body: string;
}

/** The locale an account's messages are written and link in: its own language, on France's pages. */
export function messageLocale(value: unknown): Locale {
	return marketLocaleFor("FR", toLocale(value));
}

/** Translator of `Notifications`, outside a request too (the jobs). */
export function notificationsTranslator(locale: Locale) {
	return createTranslator({
		locale,
		messages: messagesFor(locale),
		namespace: "Notifications",
	});
}

/**
 * The sentences of a stored notification, the same in the app, the email and on a lock screen. A
 * row of a kind this version does not know (written by a newer one, then rolled back) still reads
 * as something to open.
 */
export function notificationText(locale: Locale, kind: string, params: unknown): NotificationText {
	const t = notificationsTranslator(locale);
	const unknown = { title: t("kinds.unknown.title"), body: t("kinds.unknown.body") };
	if (!isNotificationKind(kind)) return unknown;
	const parsed = NOTIFICATION_KINDS[kind].params.safeParse(params);
	if (!parsed.success) return unknown;
	return {
		title: t(`kinds.${kind}.title`),
		body: t(`kinds.${kind}.body`, printed(locale, parsed.data) as never),
	};
}

/** The parameters as the sentences read them: dates and times written out, the rest as is. */
function printed(
	locale: Locale,
	params: z.infer<(typeof NOTIFICATION_KINDS)[NotificationKind]["params"]>,
) {
	if ("startsAt" in params) return appointmentValues(locale, params.startsAt, params.timeZone);
	// A civil date: read and written in UTC, it stays the day it is.
	if ("startsOn" in params) return { date: civilDay(locale, params.startsOn) };
	if ("until" in params) return { date: civilDay(locale, params.until) };
	return params;
}

function civilDay(locale: Locale, date: string) {
	return slotParts(Date.parse(date), "UTC", locale).shortDate;
}

function appointmentValues(locale: Locale, startsAt: number, timeZone: string) {
	const parts = slotParts(startsAt, timeZone, locale);
	return { date: parts.shortDate, time: slotTime(parts) };
}

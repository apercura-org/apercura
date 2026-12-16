import { createTranslator } from "next-intl";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import type { Executor } from "~/server/db-executor";
import { videoAppointmentIds, videoTypeIds } from "./types";

const translator = (locale: Locale) =>
	createTranslator({ locale, messages: messagesFor(locale), namespace: "Teleconsultation" });

/** What an email says instead of the practice's address for a type held by video; null otherwise. */
export async function videoTypePlace(
	db: Executor,
	typeId: string,
	locale: Locale,
): Promise<string | null> {
	return (await videoTypeIds(db, [typeId])).has(typeId)
		? translator(locale)("place.byVideo")
		: null;
}

/** What an appointment's emails say when it is held by video; null when it is not. */
export async function videoMailTexts(db: Executor, appointmentId: string, locale: Locale) {
	if (!(await videoAppointmentIds(db, [appointmentId])).has(appointmentId)) return null;
	const t = translator(locale);
	return { place: t("place.byVideo"), open: t("email.open"), note: t("email.note") };
}

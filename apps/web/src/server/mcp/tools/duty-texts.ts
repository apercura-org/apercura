import "server-only";

import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/locales";
import { emergencyNumbersText } from "~/lib/emergency-numbers";
import { euphonic } from "~/lib/euphony";

/**
 * "Call the pharmacy before you go: a rota can change at short notice. In an emergency, call 112
 * or 199.": the notice every page of on-duty pharmacies opens with, in `locale`.
 */
export async function dutyNotice(country: string, locale: Locale): Promise<string> {
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	return t("notice", { numbers: emergencyNumbersText(country, locale) });
}

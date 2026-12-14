import "server-only";

import { dutyInfoOf, dutyMarketOf } from "@apercura/core/duty";
import { getTranslations } from "next-intl/server";
import type { Locale } from "~/i18n/locales";
import { euphonic } from "~/lib/euphony";

/**
 * The emergency numbers a page of on-duty pharmacies names beside its rota (`DutyMarket`), or,
 * in a market without a rota, those of its guide's emergency list that answer any emergency.
 */
export function emergencyNumbersOf(country: string): string[] {
	const market = dutyMarketOf(country);
	if (market) return [...market.emergencyNumbers];
	const info = dutyInfoOf(country);
	const numbers = (info?.emergency ?? [])
		.filter((entry) => entry.label === "emergency" || entry.label === "medical")
		.map((entry) => entry.number);
	return [...new Set(numbers.length > 0 ? numbers : ["112"])];
}

/**
 * "Call the pharmacy before you go: a rota can change at short notice. In an emergency, call 112
 * or 199.": the notice every page of on-duty pharmacies opens with, in `locale`.
 */
export async function dutyNotice(country: string, locale: Locale): Promise<string> {
	const t = euphonic(await getTranslations({ locale, namespace: "Duty" }), locale);
	const numbers = new Intl.ListFormat(locale, { type: "disjunction" }).format(
		emergencyNumbersOf(country),
	);
	return t("notice", { numbers });
}

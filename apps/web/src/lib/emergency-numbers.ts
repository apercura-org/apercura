import { dutyInfoOf, dutyMarketOf } from "@apercura/core/duty";

/**
 * The emergency numbers a market's pages name: those a page of on-duty pharmacies prints beside
 * its rota (`DutyMarket`), or, in a market without a rota, those of its guide's emergency list
 * that answer any emergency.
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

/** The market's emergency numbers as one phrase in `locale`: "15 or 112". */
export const emergencyNumbersText = (country: string, locale: string): string =>
	new Intl.ListFormat(locale, { type: "disjunction" }).format(emergencyNumbersOf(country));

import type { MarketCountry } from "~/i18n/locales";
import { LEGAL_MARKETS } from "~/lib/legal/markets";

/**
 * The day a market's sources were last read, as its data page gives it ("Sources last
 * checked"), or null before its first import. A page whose facts have not changed since an
 * earlier import prints it beside the day they last changed, so that it does not look older than
 * the data page says the directory is (#354).
 */
export async function sourcesCheckedAt(country: MarketCountry): Promise<string | null> {
	return (await LEGAL_MARKETS[country].status())?.checkedAt ?? null;
}

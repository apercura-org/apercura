import { MARKET_LOCALES, type MarketCountry } from "~/i18n/locales";
import { localePath } from "~/i18n/paths";
import { siteOrigin } from "./site-url";

/**
 * The public page's address in its market's own language, the one patients there search in: the
 * address to print and to share, whatever the language of the practitioner space.
 */
export function publicPageUrl({ slug, country }: { slug: string; country: string }): string {
	const locale = MARKET_LOCALES[country as MarketCountry];
	return `${siteOrigin()}${localePath(locale, "/praticien/[slug]", { slug })}`;
}

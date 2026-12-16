import { FULL_SHARE_BPS } from "@apercura/core/retrocession";
import { LOCALE_TAGS, type Locale } from "~/i18n/locales";

/** Money and shares as the page's language writes them. */
export function retrocessionFormat(locale: Locale) {
	const money = new Intl.NumberFormat(LOCALE_TAGS[locale], { style: "currency", currency: "EUR" });
	const percent = new Intl.NumberFormat(LOCALE_TAGS[locale], {
		style: "percent",
		maximumFractionDigits: 2,
	});
	return {
		money: (cents: number) => money.format(cents / 100),
		percent: (bps: number) => percent.format(bps / FULL_SHARE_BPS),
	};
}

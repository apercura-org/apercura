import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ProseContent } from "~/components/institutional";
import { type MarketCountry, marketOf } from "~/i18n/locales";
import type { Href } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import {
	crossMarketAlternates,
	DESCRIPTION_MAX,
	fitText,
	isCrossMarketPath,
	pageMetadata,
} from "./seo";

export type InstitutionalNamespace =
	| "AboutPage"
	| "OpenSourcePage"
	| "DataPage"
	| "AccessibilityPage"
	| "PrivacyPage"
	| "LegalPage"
	| "TermsPage"
	| "LegalModules"
	| "ImpressumAt"
	| "PrivacyAt"
	| "TermsAt"
	| "AccessibilityAt"
	| "DataAt"
	| "LegalNoticeGb"
	| "PrivacyGb"
	| "TermsGb"
	| "AccessibilityGb"
	| "DataGb"
	| "LegalNoticeCz"
	| "PrivacyCz"
	| "TermsCz"
	| "AccessibilityCz"
	| "DataCz"
	| "LegalNoticeEs"
	| "PrivacyEs"
	| "TermsEs"
	| "AccessibilityEs"
	| "DataEs"
	| "LegalNoticeIt"
	| "PrivacyIt"
	| "TermsIt"
	| "AccessibilityIt"
	| "DataIt"
	| "ImpressumDe"
	| "PrivacyDe"
	| "TermsDe"
	| "AccessibilityDe"
	| "DataDe"
	| "LegalNoticeCh"
	| "PrivacyCh"
	| "TermsCh"
	| "AccessibilityCh"
	| "DataCh"
	| "LegalNoticeSi"
	| "PrivacySi"
	| "TermsSi"
	| "AccessibilitySi"
	| "DataSi"
	| "LegalNoticeEe"
	| "PrivacyEe"
	| "TermsEe"
	| "AccessibilityEe"
	| "DataEe"
	| "LegalNoticePl"
	| "PrivacyPl"
	| "TermsPl"
	| "AccessibilityPl"
	| "DataPl"
	| "LegalNoticeNo"
	| "PrivacyNo"
	| "TermsNo"
	| "AccessibilityNo"
	| "DataNo"
	| "LegalNoticeIe"
	| "PrivacyIe"
	| "TermsIe"
	| "AccessibilityIe"
	| "DataIe"
	| "LegalNoticeFi"
	| "PrivacyFi"
	| "TermsFi"
	| "AccessibilityFi"
	| "DataFi"
	| "LegalNoticeLt"
	| "PrivacyLt"
	| "TermsLt"
	| "AccessibilityLt"
	| "DataLt"
	| "LegalNoticeCy"
	| "PrivacyCy"
	| "TermsCy"
	| "AccessibilityCy"
	| "DataCy"
	| "LegalNoticeLv"
	| "PrivacyLv"
	| "TermsLv"
	| "AccessibilityLv"
	| "DataLv"
	| "LegalNoticeSe"
	| "PrivacySe"
	| "TermsSe"
	| "AccessibilitySe"
	| "DataSe"
	| "LegalNoticeMt"
	| "PrivacyMt"
	| "TermsMt"
	| "AccessibilityMt"
	| "DataMt"
	| "LegalNoticeHr"
	| "PrivacyHr"
	| "TermsHr"
	| "AccessibilityHr"
	| "DataHr"
	| "LegalNoticeNl"
	| "PrivacyNl"
	| "TermsNl"
	| "AccessibilityNl"
	| "DataNl"
	| "LegalNoticeBe"
	| "PrivacyBe"
	| "TermsBe"
	| "AccessibilityBe"
	| "DataBe"
	| "LegalNoticeDk"
	| "PrivacyDk"
	| "TermsDk"
	| "AccessibilityDk"
	| "DataDk"
	| "LegalNoticeSk"
	| "PrivacySk"
	| "TermsSk"
	| "AccessibilitySk"
	| "DataSk"
	| "LegalNoticeIs"
	| "PrivacyIs"
	| "TermsIs"
	| "AccessibilityIs"
	| "DataIs";

/**
 * The markets whose catalog writes the about page itself, in the market's language, for its own
 * sources: France's (the language catalogs' text) and each market with a catalog of its own over
 * the English one, and Belgium, whose Dutch and French overrides (`nl-BE.json`, `fr-BE.json`)
 * write its about page in full in both languages. Every other market (Austria, Germany, Switzerland, the UK, Ireland, Malta,
 * Spain, Italy) borrows a language's catalog, whose about text is France's: its page reads the
 * market-neutral `AboutPage.market` texts instead, with the market's own sources in them.
 */
export const OWN_ABOUT_MARKETS: ReadonlySet<MarketCountry> = new Set<MarketCountry>([
	"FR",
	"CZ",
	"PL",
	"EE",
	"NO",
	"FI",
	"LT",
	"SI",
	"CY",
	"LV",
	"SE",
	"HR",
	"NL",
	"BE",
	"DK",
	"SK",
	"IS",
]);

/** True when the about page of `locale` reads `AboutPage.market`, not its catalog's own text. */
export function aboutReadsMarketTexts(locale: Locale): boolean {
	return !OWN_ABOUT_MARKETS.has(marketOf(locale));
}

/** The page locale from the route params, falling back to the default locale. */
export async function localeOf(params: Promise<{ locale: string }>): Promise<Locale> {
	const { locale } = await params;
	return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
}

/**
 * Title, description (at most DESCRIPTION_MAX characters), robots (English stays noindex),
 * canonical and hreflang of an institutional page: the same page in every market
 * (`crossMarketAlternates`) when it is written for none, else the market's own languages
 * (`marketAlternates`, in `pageMetadata`).
 */
export async function institutionalMetadata(
	params: Promise<{ locale: string }>,
	namespace: InstitutionalNamespace,
	href: Href,
	/** The description, when the page words it otherwise (a market's about page). */
	description?: (locale: Locale) => Promise<string>,
): Promise<Metadata> {
	const locale = await localeOf(params);
	// Every institutional namespace carries `metaTitle` and `metaDescription`.
	const t = (await getTranslations({ locale, namespace: namespace as "AboutPage" })) as (
		key: "metaTitle" | "metaDescription",
	) => string;
	return pageMetadata({
		locale,
		href,
		title: t("metaTitle"),
		// Some legal pages summarise themselves at length: cut at a word boundary here rather
		// than mid-word by the search engine.
		description: fitText(
			[description ? await description(locale) : t("metaDescription")],
			DESCRIPTION_MAX,
		),
		indexable: true,
		...(typeof href === "string" && isCrossMarketPath(href)
			? { languages: crossMarketAlternates(href) }
			: {}),
	});
}

/**
 * Reads the prose sections of an institutional page. Section text is plain
 * (no ICU arguments), so it is read raw to keep the paragraph arrays.
 */
export async function proseSections(
	locale: Locale,
	namespace: InstitutionalNamespace,
): Promise<(key: string) => ProseContent> {
	const t = await getTranslations({ locale, namespace: namespace as "AboutPage" });
	// `raw` is typed for leaf keys; the sections object is read whole on purpose.
	const raw = t.raw as (key: string) => unknown;
	const sections = raw("sections") as Record<string, ProseContent>;
	return (key) => sections[key] ?? { heading: key };
}

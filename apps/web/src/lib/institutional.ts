import type { Metadata } from "next";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ProseContent } from "~/components/institutional";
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
	| "DataMt";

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
		description: fitText([t("metaDescription")], DESCRIPTION_MAX),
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

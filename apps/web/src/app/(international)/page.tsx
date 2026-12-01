import { Badge, BrandLogo } from "@apercura/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HeroBand } from "~/components/hero-band";
import { tileClass } from "~/components/home-tiles";
import { JsonLd } from "~/components/json-ld";
import { type LanguageOffer, LanguageSuggestion } from "~/components/language-suggestion";
import { ThemeSwitch } from "~/components/theme-switch";
import { serverEnv } from "~/env";
import { CATALOG_LANGUAGES, LOCALE_TAGS, LOCALES, marketOf, OG_LOCALES } from "~/i18n/locales";
import { getPathname, type Href } from "~/i18n/navigation";
import { LINKS } from "~/lib/links";
import { INTERNATIONAL_LOCALE, MARKETS, type Market } from "~/lib/markets";
import { rhythm, sectionTitle } from "~/lib/rhythm";

/**
 * The other languages a market's pages are read in (France: en, de, es, it; Switzerland: French
 * and Italian beside its German; Austria: none).
 */
function languagesOf(market: Extract<Market, { status: "open" }>) {
	return LOCALES.filter(
		(locale) => locale !== market.locale && marketOf(locale) === market.country,
	);
}

import { BRAND, documentMetadata, homeAlternates, siteVerification } from "~/lib/seo";
import { apercuraSiteNodes } from "~/lib/site-entities";
import { siteOrigin } from "~/lib/site-url";
import { graph, webPageNode } from "~/lib/structured-data";

/** The pages about Apercura itself, in English (they describe it as it runs in France). */
const ABOUT_LINKS = [
	{ href: "/a-propos", key: "about" },
	{ href: "/open-source", key: "openSource" },
	{ href: "/donnees", key: "data" },
	{ href: "/accessibilite", key: "accessibility" },
	{ href: "/confidentialite", key: "privacy" },
	{ href: "/mentions-legales", key: "legal" },
	{ href: "/conditions", key: "terms" },
] as const satisfies readonly { href: Href; key: string }[];

const link = "link inline-flex min-h-11 items-center text-body";
const footerLink =
	"inline-flex min-h-11 items-center text-meta text-ink underline decoration-1 underline-offset-[0.25em] hover:decoration-2";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getTranslations({ locale: INTERNATIONAL_LOCALE, namespace: "International" });
	return {
		metadataBase: new URL(siteOrigin()),
		applicationName: BRAND,
		verification: siteVerification(serverEnv),
		...(await documentMetadata({
			url: `${siteOrigin()}/`,
			locale: INTERNATIONAL_LOCALE,
			ogLocale: OG_LOCALES[INTERNATIONAL_LOCALE],
			title: t("metaTitle"),
			description: t("metaDescription"),
			robots: { index: true, follow: true },
			languages: homeAlternates(),
		})),
	};
}

/**
 * The international home: what Apercura is, the countries (France open, the others to come,
 * as plain text), and the pages about Apercura. The `x-default` of the homes' hreflang.
 */
export default async function InternationalHome() {
	setRequestLocale(INTERNATIONAL_LOCALE);
	const t = await getTranslations({ locale: INTERNATIONAL_LOCALE, namespace: "International" });
	const tSite = await getTranslations({ locale: INTERNATIONAL_LOCALE, namespace: "Site" });
	const tLocale = await getTranslations({
		locale: INTERNATIONAL_LOCALE,
		namespace: "LocaleSwitcher",
	});
	const regions = new Intl.DisplayNames([LOCALE_TAGS[INTERNATIONAL_LOCALE]], { type: "region" });
	const countryName = (code: string) => regions.of(code) ?? code;

	// The France pages in the visitor's language, offered to a browser that prefers it.
	const offers: LanguageOffer[] = await Promise.all(
		// France's interface languages; Austria (`at`, German) is linked from its country line.
		LOCALES.filter((locale) => locale !== INTERNATIONAL_LOCALE && marketOf(locale) === "FR").map(
			async (locale) => {
				const tOffer = await getTranslations({ locale, namespace: "International" });
				return {
					language: locale,
					label: tOffer("suggestion"),
					href: getPathname({ href: "/", locale }),
				};
			},
		),
	);
	const open = MARKETS.filter((market) => market.status === "open");
	const planned = MARKETS.filter((market) => market.status === "planned").sort((a, b) =>
		countryName(a.country).localeCompare(countryName(b.country), LOCALE_TAGS[INTERNATIONAL_LOCALE]),
	);

	const origin = siteOrigin();

	return (
		<>
			<JsonLd
				data={graph([
					webPageNode({
						url: `${origin}/`,
						origin,
						name: t("title"),
						description: t("metaDescription"),
						language: LOCALE_TAGS[INTERNATIONAL_LOCALE],
						partOfSite: true,
					}),
					// The site's home page: where Google reads the site name and the logo.
					...apercuraSiteNodes(),
				])}
			/>
			<header className="surface-paper">
				<div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-2 sm:px-8">
					<a
						href="/"
						aria-current="page"
						aria-label={tSite("wordmark")}
						className="-ms-1 inline-flex min-h-11 items-center rounded-field px-1 text-ink no-underline"
					>
						<BrandLogo height={28} />
					</a>
					<LanguageSuggestion
						offers={offers}
						pageLanguage={INTERNATIONAL_LOCALE}
						className={footerLink}
					/>
				</div>
			</header>
			<main id="main" tabIndex={-1} className="flex-1 outline-none">
				<HeroBand title={t("title")} lead={t("lead")} />
				<div className={`${rhythm.column} flex flex-col gap-16 py-12 lg:gap-20 lg:py-16`}>
					<section aria-labelledby="countries-heading" className={rhythm.section}>
						<div className={`${rhythm.group} max-w-[65ch]`}>
							<h2 id="countries-heading" className={sectionTitle}>
								{t("countries.heading")}
							</h2>
							<p className="text-body text-ink">{t("countries.intro")}</p>
						</div>
						{/* Tiles: the country's name is the tile's link, its other languages links of their own. */}
						<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
							{open.map((market) => (
								<li
									key={market.country}
									className={`${tileClass} relative flex flex-col justify-between gap-1 px-4 py-3`}
								>
									<div className="flex flex-wrap items-center justify-between gap-x-3">
										<a
											href={getPathname({ href: "/", locale: market.locale })}
											hrefLang={LOCALE_TAGS[market.locale]}
											className="inline-flex min-h-11 items-center type-subtitle text-ink no-underline after:absolute after:inset-0 after:rounded-panel hover:underline focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--focus-ring) focus-visible:after:outline-solid"
										>
											{t("countries.enter", { country: countryName(market.country) })}
										</a>
										<Badge tone="ink">{t("countries.open")}</Badge>
									</div>
									{languagesOf(market).length > 0 ? (
										<p className="relative text-meta text-ink-muted">
											{t("countries.alsoIn")}{" "}
											{languagesOf(market).map((locale, index) => (
												<span key={locale}>
													{index > 0 ? ", " : null}
													<a
														href={getPathname({ href: "/", locale })}
														lang={locale}
														hrefLang={locale}
														className={footerLink}
													>
														{/* A language's name, whatever the market (`fr-CH` reads "Français"). */}
														{tLocale("locale", { locale: CATALOG_LANGUAGES[locale] })}
													</a>
												</span>
											))}
										</p>
									) : null}
								</li>
							))}
							{planned.map((market) => (
								<li
									key={market.country}
									className="flex min-h-[4.25rem] flex-wrap items-center justify-between gap-x-3 rounded-panel border border-dashed border-rule-soft px-4 py-3"
								>
									<span className="type-subtitle text-ink">{countryName(market.country)}</span>
									<span className="text-meta text-ink-muted">{t("countries.soon")}</span>
								</li>
							))}
						</ul>
					</section>

					<section aria-labelledby="principles-heading" className={rhythm.section}>
						<h2 id="principles-heading" className={sectionTitle}>
							{t("principles.heading")}
						</h2>
						<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-5 text-body text-ink">
							{(t.raw("principles.list") as string[]).map((item) => (
								<li key={item}>{item}</li>
							))}
						</ul>
					</section>

					<section aria-labelledby="more-heading" className={rhythm.section}>
						<div className={`${rhythm.group} max-w-[65ch]`}>
							<h2 id="more-heading" className={sectionTitle}>
								{t("more.heading")}
							</h2>
							<p className="text-body text-ink">{t("more.intro")}</p>
						</div>
						<ul className="grid grid-cols-1 gap-x-6 min-[420px]:grid-cols-2 md:grid-cols-3">
							{ABOUT_LINKS.map((item) => (
								<li key={item.key}>
									<a
										href={getPathname({ href: item.href, locale: INTERNATIONAL_LOCALE })}
										className={link}
									>
										{tSite(`footerNav.${item.key}`)}
									</a>
								</li>
							))}
						</ul>
					</section>
				</div>
			</main>
			<footer className="surface-paper mt-auto">
				<div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 pt-16 pb-10 sm:px-8">
					<div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
						<div className="flex flex-col gap-1">
							<p className="type-wordmark">{tSite("wordmark")}</p>
							<p className="text-meta text-ink-muted">{tSite("footer.free")}</p>
							<p className="text-meta text-ink-muted">{tSite("footer.noAds")}</p>
						</div>
						<a href={LINKS.repository} className={footerLink}>
							{tSite("footer.license")}
							<span className="sr-only"> ({tSite("externalLink")})</span>
						</a>
					</div>
					<ThemeSwitch
						label={tSite("theme.label")}
						names={{
							light: tSite("theme.light"),
							dark: tSite("theme.dark"),
							system: tSite("theme.system"),
						}}
					/>
				</div>
			</footer>
		</>
	);
}

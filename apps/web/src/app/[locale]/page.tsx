import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HomeHero } from "~/components/home-hero";
import { HomeDirectory, HomeSources } from "~/components/home-sections";
import { HomeHowItWorks, HomePillars, HomeProBand } from "~/components/home-story";
import { PageGraph } from "~/components/page-graph";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { serverEnv } from "~/env";
import { routing } from "~/i18n/routing";
import { rhythm } from "~/lib/rhythm";
import { homeAlternates, pageMetadata } from "~/lib/seo";
import { apercuraSiteNodes } from "~/lib/site-entities";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
	const { locale: requested } = await params;
	// A first segment that is no locale (`/missing.txt`) is the root 404, never France's home.
	if (!hasLocale(routing.locales, requested)) notFound();
	const locale = requested;
	const t = await getTranslations({ locale, namespace: "Metadata" });
	return pageMetadata({
		locale,
		href: "/",
		title: t("homeTitle"),
		description: t("description"),
		indexable: true,
		languages: homeAlternates(),
	});
}

/**
 * One home for every market (#163), a landing page (#211): the hero band (title, the counted
 * lead, the search bar, quick links), then the same sections in the same order, each filled
 * with the market's own pages, sources and figures: the specialties and places, how it works,
 * the commitments, the figures, and the band for practitioners.
 */
export default async function HomePage({ params }: PageProps<"/[locale]">) {
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	setRequestLocale(locale);

	const tMeta = await getTranslations({ locale, namespace: "Metadata" });

	return (
		<>
			<PageGraph
				locale={locale}
				href="/"
				name={tMeta("homeTitle")}
				description={tMeta("description")}
				partOfSite
				extra={apercuraSiteNodes()}
			/>
			<SiteHeader locale={locale} href="/" />
			<main id="main" tabIndex={-1} className="flex-1 outline-none">
				<HomeHero locale={locale} />
				<div className={`${rhythm.column} flex flex-col gap-16 py-12 lg:gap-24 lg:py-16`}>
					<HomeDirectory locale={locale} />
					<HomeHowItWorks locale={locale} />
					<HomePillars locale={locale} hdsHost={serverEnv.PUBLIC_HDS_HOST} />
					<HomeSources locale={locale} />
					<HomeProBand locale={locale} />
				</div>
			</main>
			<SiteFooter locale={locale} />
		</>
	);
}

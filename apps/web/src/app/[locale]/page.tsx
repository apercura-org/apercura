import { Card, Link } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AppLinks } from "~/components/app-links";
import { HomeSearch } from "~/components/home-search";
import { HomeDirectory, HomeSources } from "~/components/home-sections";
import { PageGraph } from "~/components/page-graph";
import { SampleStamp } from "~/components/sample-stamp";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { serverEnv } from "~/env";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import { routing } from "~/i18n/routing";
import { getPillars } from "~/lib/pillars";
import { rhythm, sectionTitle } from "~/lib/rhythm";
import { homeAlternates, pageMetadata } from "~/lib/seo";
import { apercuraSiteNodes } from "~/lib/site-entities";
import { getSwissCoverageTexts } from "~/server/queries/swiss-coverage";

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

export default async function HomePage({ params }: PageProps<"/[locale]">) {
	const { locale: requested } = await params;
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	setRequestLocale(locale);

	const t = await getTranslations({ locale, namespace: "HomePage" });

	const tMeta = await getTranslations({ locale, namespace: "Metadata" });
	// One home for every market: the same sections in the same order, each filled with the
	// market's own pages, sources and figures (#163).
	const pillars = getPillars(serverEnv.PUBLIC_HDS_HOST);
	// Switzerland names the cantons whose lists it publishes, live from the directory.
	const hook = marketOf(locale) === "CH" ? (await getSwissCoverageTexts(locale)).hook : t("hook");

	return (
		<>
			<PageGraph
				locale={locale}
				href="/"
				name={tMeta("homeTitle")}
				description={tMeta("description")}
				extra={apercuraSiteNodes()}
			/>
			<SiteHeader locale={locale} href="/" />
			<main id="main" tabIndex={-1} className="flex-1 outline-none">
				<AppLinks>
					<div className={`${rhythm.column} ${rhythm.page} ${rhythm.sections}`}>
						{/* The opening: the title, one line, and the search: the page's one contained block. */}
						<div className={`${rhythm.blocks} max-w-4xl`}>
							<div className={rhythm.group}>
								<h1 className="type-display">{t("title")}</h1>
								<p className="text-lead text-ink-muted">{hook}</p>
							</div>
							<Card padding={0}>
								<div className="p-6 md:p-8">
									<HomeSearch locale={locale} idPrefix="home-search" />
								</div>
							</Card>
						</div>

						<HomeDirectory locale={locale} />

						<section
							aria-labelledby="specimen-heading"
							className="grid items-center gap-8 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16"
						>
							<div className={rhythm.group}>
								<h2 id="specimen-heading" className={sectionTitle}>
									{t("specimen.heading")}
								</h2>
								<p className="max-w-[65ch] text-body text-ink">{t("specimen.intro")}</p>
							</div>
							<SampleStamp locale={locale} />
						</section>

						<section aria-labelledby="pillars-heading" className={rhythm.section}>
							<h2 id="pillars-heading" className={sectionTitle}>
								{t("pillarsHeading")}
							</h2>
							<ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
								{pillars.map((pillar) => (
									<li key={pillar.key} className={rhythm.group}>
										<h3 className="text-body font-semibold text-ink">
											{t(`pillars.${pillar.key}.title`)}
										</h3>
										<p className="text-meta text-ink-muted">
											{pillar.key === "hostedInFrance"
												? t("pillars.hostedInFrance.description", { host: pillar.host })
												: t(`pillars.${pillar.key}.description`)}
										</p>
									</li>
								))}
							</ul>
						</section>

						<HomeSources locale={locale} />

						<section aria-labelledby="pro-heading" className={rhythm.group}>
							<h2 id="pro-heading" className={sectionTitle}>
								{t("pro.heading")}
							</h2>
							<p className="text-body text-ink">
								{t("pro.body")}{" "}
								<Link href={getPathname({ href: "/pro", locale })}>{t("pro.cta")}</Link>
							</p>
						</section>
					</div>
				</AppLinks>
			</main>
			<SiteFooter locale={locale} />
		</>
	);
}

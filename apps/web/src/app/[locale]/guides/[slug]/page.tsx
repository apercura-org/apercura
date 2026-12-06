import { Notice, ProvenanceNote } from "@apercura/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EditorialPage, editorialMetadata } from "~/components/editorial";
import { GuideBody } from "~/components/guide-body";
import { GuideList, GuideSources, GuideToc } from "~/components/guides";
import { JsonLd } from "~/components/json-ld";
import { PageFrame } from "~/components/page-frame";
import { PublicPage } from "~/components/public-page";
import { Trail, type TrailItem, trailEntries } from "~/components/trail";
import { LOCALE_TAGS, marketOf } from "~/i18n/locales";
import { getPathname, Link } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { articleJsonLd } from "~/lib/article-json-ld";
import { editorialBySlug } from "~/lib/editorial/catalog";
import { GUIDES, guideBySlug, guidesIn } from "~/lib/guides/catalog";
import { formatGuideDate, readingMinutes } from "~/lib/guides/format";
import { guideOgImageUrl } from "~/lib/guides/og";
import { getTaxonomyLabels } from "~/lib/labels";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { BRAND, pageMetadata, pickTitle } from "~/lib/seo";
import { apercuraOrganizationNode } from "~/lib/site-entities";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { breadcrumbNode, graph, webPageNode } from "~/lib/structured-data";

export const ensureStatic = "navigation";

export function generateStaticParams() {
	return GUIDES.map((guide) => ({ slug: guide.slug }));
}

type Props = PageProps<"/[locale]/guides/[slug]">;

/** A table of contents from this many `##` headings: shorter guides read without one. */
const TOC_MIN_HEADINGS = 3;
/** Other guides of the same audience printed under a guide (the index lists them all). */
const OTHER_GUIDES = 3;

async function resolve(params: Props["params"]) {
	const { locale: requested, slug } = await params;
	const locale: Locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
	const guide = guideBySlug(slug);
	// French articles about France's health system: France's pages only.
	if (!guide || marketOf(locale) !== "FR") notFound();
	return {
		locale,
		guide,
		href: { pathname: "/guides/[slug]", params: { slug: guide.slug } } as const,
	};
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { locale: requested, slug } = await params;
	const editorialLocale: Locale = hasLocale(routing.locales, requested)
		? requested
		: routing.defaultLocale;
	const article = editorialBySlug(editorialLocale, slug);
	if (article) return editorialMetadata(editorialLocale, article);
	const { locale, guide, href } = await resolve(params);
	const metadata = await pageMetadata({
		locale,
		href,
		title: pickTitle([
			`${guide.title} · ${BRAND}`,
			...(guide.shortTitle ? [`${guide.shortTitle} · ${BRAND}`, guide.shortTitle] : []),
			guide.title,
		]),
		description: guide.description,
		indexable: true,
		ownImage: { url: guideOgImageUrl(guide.slug), alt: guide.title },
	});
	// An article: its dates for the Open Graph card (the shared builder prints a website).
	return {
		...metadata,
		openGraph: {
			...metadata.openGraph,
			type: "article",
			publishedTime: guide.publishedAt,
			modifiedTime: guide.updatedAt,
		},
	};
}

export default async function GuidePage({ params }: Props) {
	const { locale: requested, slug } = await params;
	const editorialLocale: Locale = hasLocale(routing.locales, requested)
		? requested
		: routing.defaultLocale;
	const article = editorialBySlug(editorialLocale, slug);
	if (article) {
		setRequestLocale(editorialLocale);
		return <EditorialPage locale={editorialLocale} article={article} />;
	}
	const { locale, guide, href } = await resolve(params);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Guides" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const labels = await getTaxonomyLabels(locale);
	const origin = siteOrigin();
	const url = absoluteUrl(href, locale);
	const category = t(`categories.${guide.category}.label`);
	const trail: TrailItem[] = [
		{ label: t("title"), href: "/guides" },
		{ label: guide.shortTitle ?? guide.title, href },
	];
	const others = guidesIn(guide.category)
		.filter((other) => other.slug !== guide.slug)
		.slice(0, OTHER_GUIDES);
	// The text is French whatever the interface language: say so to assistive technology.
	const lang = locale === "fr" ? undefined : "fr";
	const updated = formatGuideDate(locale, guide.updatedAt);
	const reviewed = formatGuideDate(locale, guide.reviewedAt);

	return (
		<PublicPage locale={locale} href={href}>
			<JsonLd
				data={graph([
					{
						...webPageNode({
							url,
							origin,
							name: guide.title,
							description: guide.description,
							language: LOCALE_TAGS.fr,
							hasBreadcrumb: true,
							mainEntity: `${url}#article`,
							dateModified: guide.updatedAt,
						}),
						lastReviewed: guide.reviewedAt,
					},
					breadcrumbNode(url, await trailEntries(locale, trail)),
					articleJsonLd({
						url,
						origin,
						headline: guide.title,
						description: guide.description,
						language: LOCALE_TAGS.fr,
						datePublished: guide.publishedAt,
						dateModified: guide.updatedAt,
						image: guideOgImageUrl(guide.slug),
						section: category,
						editorialTeam: {
							name: t("editorialTeam"),
							url: `${origin}${getPathname({ href: "/a-propos", locale })}`,
						},
						citations: guide.sources.map((source) => ({
							name: source.title,
							url: source.url,
							publisher: source.publisher,
						})),
						wordCount: guide.wordCount,
					}),
					// The publisher the article refers to, whole: the same node as on the homes.
					apercuraOrganizationNode(),
				])}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={guide.title}
				titleLang={lang}
				lead={guide.description}
				leadLang={lang}
				meta={
					<>
						<p className="flex flex-wrap gap-x-5 gap-y-1 text-meta text-ink">
							<span>{category}</span>
							<span>
								<span className="me-1.5 text-ink-muted">{t("imprintUpdated")}</span>
								<time dateTime={guide.updatedAt}>{updated}</time>
							</span>
							<span>
								<span className="me-1.5 text-ink-muted">{t("imprintReviewed")}</span>
								<time dateTime={guide.reviewedAt}>{reviewed}</time>
							</span>
							<span>{t("readingTime", { minutes: readingMinutes(guide.wordCount) })}</span>
						</p>
						<p className="text-meta text-ink-muted">{t("byline")}</p>
						{lang ? <p className="text-meta text-ink">{t("frenchOnly")}</p> : null}
					</>
				}
			>
				<div className="grid gap-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:gap-16">
					<article lang={lang} className={`${rhythm.blocks} min-w-0`}>
						{guide.category === "patients" ? (
							<Notice role="none" title={t("emergencyTitle")} className="max-w-[65ch]">
								<p>{t("emergencyBody")}</p>
							</Notice>
						) : null}
						<GuideBody tokens={guide.tokens} externalLabel={tSite("externalLink")} />
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("disclaimer")}</p>
						<GuideSources locale={locale} sources={guide.sources} />
						<ProvenanceNote
							locale={LOCALE_TAGS[locale]}
							sourceLabel={t("imprintSource")}
							source={t("editorialTeam")}
							updatedLabel={t("imprintUpdated")}
							updatedAt={guide.updatedAt}
						/>
					</article>
					<div className={`${rhythm.blocks} lg:sticky lg:top-8 lg:self-start`}>
						{guide.headings.length >= TOC_MIN_HEADINGS ? (
							<GuideToc locale={locale} headings={guide.headings} />
						) : null}
						{guide.listings.length > 0 ? (
							<nav aria-labelledby="guide-listings-heading" className={rhythm.group}>
								<h2 id="guide-listings-heading" className="type-subtitle text-ink">
									{t("findPractitioners")}
								</h2>
								<ul className="flex flex-col">
									{guide.listings.map((listing) => (
										<li key={listing}>
											<Link
												href={{ pathname: "/[specialite]", params: { specialite: listing } }}
												className={`link ${standaloneLink} text-meta`}
											>
												{labels.listing(listing) ?? listing}
											</Link>
										</li>
									))}
									<li>
										<Link href="/annuaire" className={`link ${standaloneLink} text-meta`}>
											{tSite("footerNav.directory")}
										</Link>
									</li>
								</ul>
							</nav>
						) : null}
					</div>
				</div>
				{others.length > 0 ? (
					<section aria-labelledby="other-guides-heading" className={rhythm.section}>
						<h2 id="other-guides-heading" className={sectionTitle}>
							{t("otherGuides")}
						</h2>
						<GuideList locale={locale} guides={others} />
						<p>
							<Link href="/guides" className={`link ${standaloneLink} text-body font-semibold`}>
								{t("allGuides")}
							</Link>
						</p>
					</section>
				) : null}
			</PageFrame>
		</PublicPage>
	);
}

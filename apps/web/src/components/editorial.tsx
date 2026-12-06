import { getTranslations } from "next-intl/server";
import { JsonLd } from "~/components/json-ld";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { Trail, trailEntries } from "~/components/trail";
import { LOCALE_TAGS, type Locale } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import { articleJsonLd } from "~/lib/article-json-ld";
import { type EditorialArticle, editorialFor } from "~/lib/editorial/catalog";
import { formatGuideDate } from "~/lib/guides/format";
import { rhythm, sectionTitle, standaloneLink } from "~/lib/rhythm";
import { BRAND, ogImageUrl, pageMetadata, pickTitle } from "~/lib/seo";
import { apercuraOrganizationNode } from "~/lib/site-entities";
import { absoluteUrl, siteOrigin } from "~/lib/site-url";
import { breadcrumbNode, graph, itemListNode, webPageNode } from "~/lib/structured-data";

const hrefOf = (article: EditorialArticle) => ({
	pathname: "/guides/[slug]" as const,
	params: { slug: article.slug },
});

export async function EditorialList({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "Editorial" });
	const articles = editorialFor(locale);
	return (
		<>
			{(["news", "guide"] as const).map((kind) => {
				const items = articles.filter((article) => article.kind === kind);
				return items.length ? (
					<PageSection key={kind} id={`editorial-${kind}`} title={t(kind)}>
						<ul className="flex flex-col gap-5">
							{items.map((article) => (
								<li key={article.slug} lang={LOCALE_TAGS[article.locale]} className={rhythm.group}>
									<Link href={hrefOf(article)} className={`link ${standaloneLink} type-subtitle`}>
										{article.title}
									</Link>
									<p className="max-w-[65ch] text-body text-ink">{article.description}</p>
									<time className="text-meta text-ink-muted" dateTime={article.publishedAt}>
										{formatGuideDate(locale, article.publishedAt)}
									</time>
								</li>
							))}
						</ul>
					</PageSection>
				) : null;
			})}
		</>
	);
}

export async function editorialIndexMetadata(locale: Locale) {
	const t = await getTranslations({ locale, namespace: "Editorial" });
	return pageMetadata({
		locale,
		href: "/guides",
		title: pickTitle([`${t("title")} · ${BRAND}`, t("title")]),
		description: t("lead"),
		indexable: true,
		languages: {},
	});
}
export async function EditorialIndex({ locale }: { locale: Locale }) {
	const t = await getTranslations({ locale, namespace: "Editorial" });
	const trail = [{ label: t("title"), href: "/guides" as const }];
	const url = absoluteUrl("/guides", locale);
	return (
		<PublicPage locale={locale} href="/guides">
			<PageFrame
				title={t("title")}
				lead={t("lead")}
				trail={<Trail locale={locale} items={trail} />}
			>
				<PageGraph
					locale={locale}
					href="/guides"
					name={t("title")}
					description={t("lead")}
					trail={trail}
					type="CollectionPage"
					extra={[
						itemListNode({
							url,
							name: t("title"),
							items: editorialFor(locale).map((item) => ({
								name: item.title,
								url: absoluteUrl(hrefOf(item), locale),
							})),
						}),
					]}
				/>
				<EditorialList locale={locale} />
			</PageFrame>
		</PublicPage>
	);
}

export async function editorialMetadata(locale: Locale, article: EditorialArticle) {
	const metadata = await pageMetadata({
		locale,
		href: hrefOf(article),
		title: pickTitle([`${article.title} · ${BRAND}`, article.title]),
		description: article.description,
		indexable: locale === article.locale,
		languages: {},
		image: "annuaire",
	});
	return {
		...metadata,
		openGraph: {
			...metadata.openGraph,
			type: "article" as const,
			publishedTime: article.publishedAt,
			modifiedTime: article.updatedAt,
		},
	};
}

export async function EditorialPage({
	locale,
	article,
}: {
	locale: Locale;
	article: EditorialArticle;
}) {
	const t = await getTranslations({ locale, namespace: "Editorial" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const href = hrefOf(article);
	const origin = siteOrigin();
	const url = absoluteUrl(href, locale);
	const trail = [
		{ label: t("title"), href: "/guides" as const },
		{ label: article.title, href },
	];
	const language = LOCALE_TAGS[article.locale];
	return (
		<PublicPage locale={locale} href={href}>
			<JsonLd
				data={graph([
					webPageNode({
						url,
						origin,
						name: article.title,
						description: article.description,
						language,
						hasBreadcrumb: true,
						mainEntity: `${url}#article`,
						dateModified: article.updatedAt,
					}),
					breadcrumbNode(url, await trailEntries(locale, trail)),
					articleJsonLd({
						url,
						origin,
						headline: article.title,
						description: article.description,
						language,
						datePublished: article.publishedAt,
						dateModified: article.updatedAt,
						kind: article.kind === "news" ? "NewsArticle" : "Article",
						image: ogImageUrl("annuaire", locale),
						section: t(article.kind),
						editorialTeam: { name: BRAND, url: absoluteUrl("/a-propos", locale) },
						citations: article.sources.map((source) => ({
							name: source.title,
							url: source.url,
							publisher: source.publisher,
						})),
					}),
					apercuraOrganizationNode(),
				])}
			/>
			<PageFrame
				title={article.title}
				titleLang={language}
				lead={article.description}
				leadLang={language}
				trail={<Trail locale={locale} items={trail} />}
				meta={
					<p className="text-meta text-ink-muted">
						{t(article.kind)} · {BRAND} · {t("published")}{" "}
						<time dateTime={article.publishedAt}>
							{formatGuideDate(locale, article.publishedAt)}
						</time>
						{" · "}
						{t("updated")}{" "}
						<time dateTime={article.updatedAt}>{formatGuideDate(locale, article.updatedAt)}</time>
					</p>
				}
			>
				<article lang={language} className={rhythm.blocks}>
					{article.sections.map((section, index) => (
						<PageSection
							key={section.heading}
							id={`editorial-section-${index + 1}`}
							title={section.heading}
						>
							{section.paragraphs.map((paragraph) => (
								<p key={paragraph} className="max-w-[65ch] text-body text-ink">
									{paragraph}
								</p>
							))}
							<p className="text-meta text-ink-muted">
								{section.evidence.map((sourceIndex) => (
									<a
										key={sourceIndex}
										className={`link ${standaloneLink} me-3`}
										href={`#editorial-source-${sourceIndex + 1}`}
									>
										[{sourceIndex + 1}]{" "}
										<span className="sr-only">{article.sources[sourceIndex]?.title}</span>
									</a>
								))}
							</p>
						</PageSection>
					))}
				</article>
				<section aria-labelledby="editorial-sources" className={rhythm.section}>
					<h2 id="editorial-sources" className={sectionTitle}>
						{t("sources")}
					</h2>
					<ol className="list-decimal space-y-3 ps-6">
						{article.sources.map((source, index) => (
							<li key={source.url} id={`editorial-source-${index + 1}`}>
								<a className={`link ${standaloneLink} text-body`} href={source.url}>
									{source.title}
									<span className="sr-only"> ({tSite("externalLink")})</span>
								</a>
								<p className="text-meta text-ink-muted">
									{source.publisher} · {t("checked")}{" "}
									<time dateTime={source.checkedAt}>
										{formatGuideDate(locale, source.checkedAt)}
									</time>
								</p>
							</li>
						))}
					</ol>
				</section>
				<Link href="/annuaire" className={`link ${standaloneLink} text-body font-semibold`}>
					{tSite("footerNav.directory")}
				</Link>
			</PageFrame>
		</PublicPage>
	);
}

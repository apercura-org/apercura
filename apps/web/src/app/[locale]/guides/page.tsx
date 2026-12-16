import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EditorialIndex, EditorialList, editorialIndexMetadata } from "~/components/editorial";
import { GuideList } from "~/components/guides";
import { PageFrame } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { Trail } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import { editorialFor } from "~/lib/editorial/catalog";
import { guidesIn, listedGuides } from "~/lib/guides/catalog";
import { GUIDE_CATEGORIES } from "~/lib/guides/guide";
import { localeOf } from "~/lib/institutional";
import { type ModulesParams, modulesOf } from "~/lib/public-modules";
import { sectionTitle } from "~/lib/rhythm";
import { pageMetadata } from "~/lib/seo";
import { siteOrigin } from "~/lib/site-url";
import { itemListNode } from "~/lib/structured-data";

export const ensureStatic = "navigation";

const HREF = "/guides" as const;

export async function generateMetadata({ params }: { params: ModulesParams }) {
	const locale = await localeOf(params);
	// French articles about France's health system: France's pages only.
	if (marketOf(locale) !== "FR") {
		if (editorialFor(locale).length === 0) notFound();
		return editorialIndexMetadata(locale);
	}
	const t = await getTranslations({ locale, namespace: "Guides" });
	return pageMetadata({
		locale,
		href: HREF,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** The guides, by audience: patients first, then health practitioners. */
export default async function GuidesIndex({ params }: { params: ModulesParams }) {
	const modules = modulesOf((await params).modules);
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") {
		if (editorialFor(locale).length === 0) notFound();
		setRequestLocale(locale);
		return <EditorialIndex locale={locale} />;
	}
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Guides" });
	const origin = siteOrigin();
	const url = `${origin}${getPathname({ href: HREF, locale })}`;

	return (
		<PublicPage locale={locale} href={HREF}>
			<PageFrame
				trail={<Trail locale={locale} items={[{ label: t("title"), href: HREF }]} />}
				title={t("title")}
				lead={t("lead")}
				meta={
					locale === "fr" ? null : (
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("frenchOnly")}</p>
					)
				}
			>
				<PageGraph
					locale={locale}
					href={HREF}
					name={t("title")}
					description={t("lead")}
					trail={[{ label: t("title"), href: HREF }]}
					type="CollectionPage"
					extra={[
						itemListNode({
							url,
							name: t("title"),
							items: [...editorialFor(locale), ...listedGuides(modules)].map((guide) => ({
								name: guide.title,
								url: `${origin}${getPathname({
									href: { pathname: "/guides/[slug]", params: { slug: guide.slug } },
									locale,
								})}`,
							})),
						}),
					]}
				/>
				<EditorialList locale={locale} />
				{GUIDE_CATEGORIES.map((category) => (
					<section
						key={category}
						id={category}
						aria-labelledby={`${category}-heading`}
						className="grid scroll-mt-6 gap-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12"
					>
						<div className="flex flex-col gap-2">
							<h2 id={`${category}-heading`} className={sectionTitle}>
								{t(`categories.${category}.heading`)}
							</h2>
							<p className="max-w-[45ch] text-body text-ink">{t(`categories.${category}.intro`)}</p>
						</div>
						<GuideList locale={locale} guides={guidesIn(category, modules)} />
					</section>
				))}
			</PageFrame>
		</PublicPage>
	);
}

import { FULL_SHARE_BPS, type RetrocessionInput } from "@apercura/core/retrocession";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClientIsland } from "~/components/client-island";
import { GuideSources } from "~/components/guides";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { PublicTools } from "~/components/public-tools";
import { RetrocessionBreakdown } from "~/components/retrocession/breakdown";
import { RetrocessionCalculator } from "~/components/retrocession/calculator";
import { Trail, type TrailItem } from "~/components/trail";
import { LOCALE_TAGS, marketOf } from "~/i18n/locales";
import { localeOf } from "~/lib/institutional";
import { type ModulesParams, modulesOf } from "~/lib/public-modules";
import { retrocessionFormat } from "~/lib/retrocession-format";
import { FEE_SPLIT_PATH } from "~/lib/retrocession-path";
import { RETROCESSION_SOURCES } from "~/lib/retrocession-sources";
import { pageMetadata } from "~/lib/seo";

export const ensureStatic = "navigation";

/** The worked example: a share that falls between two cents, so the rounding shows. */
const EXAMPLE = {
	feeLinesCents: [41_250, 38_800, 43_625],
	locumShareBps: 6_500,
	travel: { totalCents: 5_400, locumShareBps: FULL_SHARE_BPS },
} satisfies RetrocessionInput;

type Props = { params: ModulesParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	// The split follows French contracts and declarations: France's pages only.
	if (marketOf(locale) !== "FR") notFound();
	const t = await getTranslations({ locale, namespace: "Retrocession.page" });
	return pageMetadata({
		locale,
		href: FEE_SPLIT_PATH,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** A locum period's fee split: the calculator, then the method, an example and the sources. */
export default async function RetrocessionPage({ params }: Props) {
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") notFound();
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "Retrocession.page" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const { money, percent } = retrocessionFormat(locale);
	const listOf = new Intl.ListFormat(LOCALE_TAGS[locale], { type: "conjunction" });
	const trail: TrailItem[] = [
		{ label: tSite("navPro"), href: "/pro" },
		{ label: t("title"), href: FEE_SPLIT_PATH },
	];
	const paragraph = "max-w-[65ch] text-body text-ink";
	const list = "flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink";

	return (
		<PublicPage locale={locale} href={FEE_SPLIT_PATH}>
			<PageGraph
				locale={locale}
				href={FEE_SPLIT_PATH}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
			>
				<PageSection id="calculator-heading" title={t("calculatorHeading")}>
					{/* /theme.js marks the document `data-js`: without it, the method below stands alone. */}
					<p className={`${paragraph} [html[data-js]_&]:hidden`}>{t("noScript")}</p>
					<div className="hidden [html[data-js]_&]:block">
						<ClientIsland
							locale={locale}
							namespaces={["Retrocession.form", "Retrocession.breakdown"]}
						>
							<RetrocessionCalculator />
						</ClientIsland>
					</div>
				</PageSection>

				<PageSection id="what-heading" title={t("whatHeading")}>
					{(t.raw("what") as string[]).map((text) => (
						<p key={text} className={paragraph}>
							{text}
						</p>
					))}
				</PageSection>

				<PageSection id="formula-heading" title={t("formulaHeading")}>
					<ul className={list}>
						{(t.raw("formula") as string[]).map((text) => (
							<li key={text}>{text}</li>
						))}
					</ul>
					<p className={paragraph}>{t("rounding")}</p>
				</PageSection>

				<PageSection
					id="example-heading"
					title={t("exampleHeading")}
					intro={t("example", {
						days: listOf.format(EXAMPLE.feeLinesCents.map(money)),
						share: percent(EXAMPLE.locumShareBps),
						travel: money(EXAMPLE.travel.totalCents),
						travelShare: percent(EXAMPLE.travel.locumShareBps),
					})}
				>
					<RetrocessionBreakdown input={EXAMPLE} />
				</PageSection>

				<PageSection id="books-heading" title={t("booksHeading")}>
					<ul className={list}>
						{(t.raw("books") as string[]).map((text) => (
							<li key={text}>{text}</li>
						))}
					</ul>
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("disclaimer")}</p>
				</PageSection>

				<GuideSources locale={locale} sources={RETROCESSION_SOURCES} intro={t("sourcesIntro")} />

				<PublicTools
					locale={locale}
					current={FEE_SPLIT_PATH}
					modules={modulesOf((await params).modules)}
				/>
			</PageFrame>
		</PublicPage>
	);
}

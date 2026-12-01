import { Fact, FactList } from "@apercura/ui";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalFactValue, type ProseContent, ProseSection } from "~/components/institutional";
import { PageFrame } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { Trail } from "~/components/trail";
import { serverEnv } from "~/env";
import { marketOf } from "~/i18n/locales";
import { Link } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import {
	aboutReadsMarketTexts,
	institutionalMetadata,
	localeOf,
	proseSections,
} from "~/lib/institutional";
import { legalFacts } from "~/lib/legal";
import { getHomeSources } from "~/server/queries/home";

export const ensureStatic = "navigation";

const HREF = "/a-propos" as const;

/** The market's about texts (`AboutPage.market`): its name and its own sources in them. */
async function marketTexts(locale: Locale) {
	const t = await getTranslations({ locale, namespace: "AboutPage.market" });
	const country = marketOf(locale);
	const where = t("where", { market: country });
	const sources = (await getHomeSources(country)) ?? "";
	return {
		metaDescription: t("metaDescription", { where }),
		lead: t("lead", { where }),
		section: (key: "what" | "how" | "who"): ProseContent => ({
			heading: t(`${key}.heading`),
			body:
				key === "what"
					? [t("what.body", { where }), t("what.claim")]
					: key === "how"
						? [t("how.body", { sources })]
						: [t("who.body")],
		}),
	};
}

export function generateMetadata({ params }: PageProps<"/[locale]/a-propos">) {
	return institutionalMetadata(params, "AboutPage", HREF, async (locale) => {
		if (!aboutReadsMarketTexts(locale)) {
			return (await getTranslations({ locale, namespace: "AboutPage" }))("metaDescription");
		}
		return (await marketTexts(locale)).metaDescription;
	});
}

/**
 * The about page, the same page in every market (hreflang between them, `/a-propos`): France and
 * the markets with a catalog of their own write it in full; the others (`aboutReadsMarketTexts`)
 * keep its principles and say what they do and where their pages come from in the language's
 * market-neutral texts, naming their own sources, never France's.
 */
export default async function AboutPage({ params }: PageProps<"/[locale]/a-propos">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "AboutPage" });
	const own = await proseSections(locale, "AboutPage");
	const market = aboutReadsMarketTexts(locale) ? await marketTexts(locale) : null;
	// The principles and the "no tracking" rules hold for every market: always the catalog's own.
	const section = (key: "what" | "principles" | "noTracking" | "how" | "who") =>
		market && key !== "principles" && key !== "noTracking" ? market.section(key) : own(key);
	const facts = legalFacts(serverEnv);
	const link = "link inline-flex min-h-11 items-center text-body font-semibold";

	return (
		<PublicPage locale={locale} href={HREF}>
			<PageGraph
				locale={locale}
				href={HREF}
				name={t("title")}
				trail={[{ label: t("title"), href: HREF }]}
				type="AboutPage"
			/>
			<PageFrame
				trail={<Trail locale={locale} items={[{ label: t("title"), href: HREF }]} />}
				title={t("title")}
				lead={market ? market.lead : t("lead")}
			>
				<ProseSection id="ce-que-fait-apercura" content={section("what")} />
				<ProseSection id="principes" content={section("principles")} />
				{/* What the site never does to its visitors (#316), the privacy policy holding the details. */}
				<ProseSection id="sans-pistage" content={section("noTracking")}>
					<p>
						<Link href="/confidentialite" className={link}>
							{t("links.privacy")}
						</Link>
					</p>
				</ProseSection>
				<ProseSection id="sources" content={section("how")}>
					<p>
						<Link href="/donnees" className={link}>
							{t("links.data")}
						</Link>
					</p>
				</ProseSection>
				<ProseSection id="qui" content={section("who")}>
					<FactList missing={(fields) => fields}>
						<Fact
							label={t("fields.publisher")}
							value={<LegalFactValue fact={facts.publisherName} />}
						/>
						<Fact
							label={t("fields.contact")}
							value={<LegalFactValue fact={facts.contactEmail} email />}
						/>
					</FactList>
					<p>
						<Link href="/open-source" className={link}>
							{t("links.openSource")}
						</Link>
					</p>
				</ProseSection>
			</PageFrame>
		</PublicPage>
	);
}

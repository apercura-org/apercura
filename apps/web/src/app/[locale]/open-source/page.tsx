import { buttonClass, Fact, FactList } from "@apercura/ui";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ExternalLink, ProseSection } from "~/components/institutional";
import { PageFrame } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { Trail } from "~/components/trail";
import { Link } from "~/i18n/navigation";
import { institutionalMetadata, localeOf, proseSections } from "~/lib/institutional";
import { LINKS } from "~/lib/links";
import { rhythm, sectionTitle } from "~/lib/rhythm";

export const ensureStatic = "navigation";

const HREF = "/open-source" as const;

export function generateMetadata({ params }: PageProps<"/[locale]/open-source">) {
	return institutionalMetadata(params, "OpenSourcePage", HREF);
}

export default async function OpenSourcePage({ params }: PageProps<"/[locale]/open-source">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "OpenSourcePage" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const section = await proseSections(locale, "OpenSourcePage");
	const external = tSite("externalLink");

	return (
		<PublicPage locale={locale} href={HREF}>
			<PageGraph
				locale={locale}
				href={HREF}
				name={t("title")}
				trail={[{ label: t("title"), href: HREF }]}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={[{ label: t("title"), href: HREF }]} />}
				title={t("title")}
				lead={t("lead")}
			>
				<ProseSection id="licence" content={section("licence")}>
					<FactList missing={(fields) => fields}>
						<Fact
							label={t("facts.licence")}
							value={
								<ExternalLink href={LINKS.agplText} externalLabel={external}>
									{t("facts.licenceValue")}
								</ExternalLink>
							}
						/>
						<Fact
							label={t("facts.repository")}
							value={
								<ExternalLink href={LINKS.repository} externalLabel={external}>
									github.com/apercura-org/apercura
								</ExternalLink>
							}
						/>
						<Fact
							label={t("facts.data")}
							value={
								<Link href="/donnees" className="link">
									{t("dataValue")}
								</Link>
							}
						/>
					</FactList>
				</ProseSection>
				<ProseSection id="possible" content={section("can")} />
				<ProseSection id="auto-hebergement" content={section("selfHost")} />
				<section aria-labelledby="repository-heading" className={rhythm.section}>
					<div className={rhythm.group}>
						<h2 id="repository-heading" className={sectionTitle}>
							{t("cta.heading")}
						</h2>
						<p className="max-w-[65ch] text-body text-ink">{t("cta.body")}</p>
					</div>
					<p>
						<a
							href={LINKS.repository}
							rel="noopener noreferrer"
							className={buttonClass("ink", "lg")}
						>
							{t("cta.link")}
							<span className="sr-only"> ({external})</span>
						</a>
					</p>
				</section>
			</PageFrame>
		</PublicPage>
	);
}

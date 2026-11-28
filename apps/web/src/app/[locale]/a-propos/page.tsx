import { Fact, FactList } from "@apercura/ui";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LegalFactValue, ProseSection } from "~/components/institutional";
import { PageFrame } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { Trail } from "~/components/trail";
import { serverEnv } from "~/env";
import { Link } from "~/i18n/navigation";
import { institutionalMetadata, localeOf, proseSections } from "~/lib/institutional";
import { legalFacts } from "~/lib/legal";

export const ensureStatic = "navigation";

const HREF = "/a-propos" as const;

export function generateMetadata({ params }: PageProps<"/[locale]/a-propos">) {
	return institutionalMetadata(params, "AboutPage", HREF);
}

export default async function AboutPage({ params }: PageProps<"/[locale]/a-propos">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "AboutPage" });
	const section = await proseSections(locale, "AboutPage");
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
				lead={t("lead")}
			>
				<ProseSection id="ce-que-fait-apercura" content={section("what")} />
				<ProseSection id="principes" content={section("principles")} />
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

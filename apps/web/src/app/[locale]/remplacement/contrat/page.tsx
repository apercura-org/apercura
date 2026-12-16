import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClientIsland } from "~/components/client-island";
import { ContractGenerator } from "~/components/locum-contract/generator";
import { ContractNotice, DentistContract } from "~/components/locum-contract/notices";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { PublicPage } from "~/components/public-page";
import { PublicTools } from "~/components/public-tools";
import { Trail, type TrailItem } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { localeOf } from "~/lib/institutional";
import { CONTRACT_GENERATOR_PATH } from "~/lib/locum-contract-path";
import { type ModulesParams, modulesOf } from "~/lib/public-modules";
import { pageMetadata } from "~/lib/seo";

// Static as the other public pages: the proxy answers 404 here while the contracts are switched
// off (`switchedOffPage`), so the flag is read for each request and not once at build time.
export const ensureStatic = "navigation";

type Props = { params: ModulesParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	// The contract follows French law: France's pages only.
	if (marketOf(locale) !== "FR") notFound();
	const t = await getTranslations({ locale, namespace: "LocumContract.page" });
	return pageMetadata({
		locale,
		href: CONTRACT_GENERATOR_PATH,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** The public generator of replacement contracts: a form, a PDF, nothing kept. */
export default async function ContractGeneratorPage({ params }: Props) {
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") notFound();
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "LocumContract.page" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const trail: TrailItem[] = [
		{ label: tSite("navPro"), href: "/pro" },
		{ label: t("title"), href: CONTRACT_GENERATOR_PATH },
	];
	return (
		<PublicPage locale={locale} href={CONTRACT_GENERATOR_PATH}>
			<PageGraph
				locale={locale}
				href={CONTRACT_GENERATOR_PATH}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
			>
				<ContractNotice locale={locale} />
				<PageSection id="form-heading" title={t("formHeading")}>
					{/* /theme.js marks the document `data-js`: without it, the form could do nothing. */}
					<p className="max-w-[65ch] text-body text-ink [html[data-js]_&]:hidden">
						{t("noScript")}
					</p>
					<div className="hidden [html[data-js]_&]:block">
						<ClientIsland
							locale={locale}
							namespaces={[
								"LocumContract.form",
								"LocumContract.days",
								"LocumContract.generator",
								"booking.panel.altcha",
							]}
						>
							<ContractGenerator dentists={<DentistContract locale={locale} />} />
						</ClientIsland>
					</div>
				</PageSection>
				<PageSection id="next-heading" title={t("nextHeading")}>
					<ol className="flex max-w-[65ch] list-decimal flex-col gap-2 ps-6 text-body text-ink">
						{(["read", "sign", "send"] as const).map((step) => (
							<li key={step}>{t(`next.${step}`)}</li>
						))}
					</ol>
				</PageSection>
				<PublicTools
					locale={locale}
					current={CONTRACT_GENERATOR_PATH}
					modules={modulesOf((await params).modules)}
				/>
			</PageFrame>
		</PublicPage>
	);
}

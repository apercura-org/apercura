import { API_COUNTRIES, API_MARKETS, apiCredit, apiRegisters } from "@apercura/core/api";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { FormIsland } from "~/components/pro-api/form-island";
import { ApiRequestForm } from "~/components/pro-api/request-form";
import { PublicPage } from "~/components/public-page";
import { TextLink } from "~/components/text-link";
import { Trail, type TrailItem } from "~/components/trail";
import { LOCALE_TAGS, marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import { localeOf } from "~/lib/institutional";
import { CONTACT_OPTOUT_PATH, PRO_API_PAGE_PATH } from "~/lib/pro-api-paths";
import { standaloneLink } from "~/lib/rhythm";
import { pageMetadata } from "~/lib/seo";

// Static as the other public pages: the proxy answers 404 here while the page is switched off
// (`switchedOffPage`), so the flag is read for each request and not once at build time.
export const ensureStatic = "navigation";

type Props = PageProps<"/[locale]/api">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	// Written for French software makers and under French rules: France's pages only.
	if (marketOf(locale) !== "FR") notFound();
	const t = await getTranslations({ locale, namespace: "ProApi.page" });
	return pageMetadata({
		locale,
		href: PRO_API_PAGE_PATH,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** France's sources in the API, with the credit to print: the allow-list itself, never a copy. */
function frenchSources() {
	const registers = [
		...Object.values(apiRegisters("FR", "practitioner")),
		...Object.values(apiRegisters("FR", "establishment")),
	];
	const ids = [
		...registers.flatMap((register) => register.sources),
		...(API_MARKETS.FR?.places ?? []),
	];
	return [...new Set(ids)].map((id) => apiCredit("FR", id));
}

/** What the API for professionals' software holds, under which licences, and how to ask for it. */
export default async function ProApiPage({ params }: Props) {
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") notFound();
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "ProApi.page" });
	const regions = new Intl.DisplayNames([LOCALE_TAGS[locale]], { type: "region" });
	const list = new Intl.ListFormat(LOCALE_TAGS[locale], { type: "conjunction" });
	const countries = (codes: readonly string[]) =>
		list.format(
			codes
				.map((code) => regions.of(code) ?? code)
				.sort((a, b) => a.localeCompare(b, LOCALE_TAGS[locale])),
		);
	const trail: TrailItem[] = [{ label: t("title"), href: PRO_API_PAGE_PATH }];
	return (
		<PublicPage locale={locale} href={PRO_API_PAGE_PATH}>
			<PageGraph
				locale={locale}
				href={PRO_API_PAGE_PATH}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
			>
				<PageSection id="content-heading" title={t("contentHeading")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						<li>
							{t("content.practitioners", { countries: countries(API_COUNTRIES.practitioners) })}
						</li>
						<li>
							{t("content.establishments", { countries: countries(API_COUNTRIES.establishments) })}
						</li>
						<li>{t("content.duty", { countries: countries(API_COUNTRIES.duty) })}</li>
						<li>{t("content.places", { countries: countries(API_COUNTRIES.places) })}</li>
					</ul>
				</PageSection>
				<PageSection id="licences-heading" title={t("licencesHeading")} intro={t("licencesIntro")}>
					<ul className="flex max-w-[65ch] flex-col gap-4 text-body text-ink">
						{frenchSources().map((source) => (
							<li key={source.id} lang="fr" className="flex flex-col">
								<span className="font-semibold">{source.name}</span>
								<span>
									{source.publisher}, {source.licence}
								</span>
							</li>
						))}
					</ul>
					<p className="max-w-[65ch] text-body text-ink">{t("licencesOther")}</p>
				</PageSection>
				<PageSection id="not-heading" title={t("notHeading")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						{(["contact", "health", "owner", "removed"] as const).map((item) => (
							<li key={item}>{t(`not.${item}`)}</li>
						))}
					</ul>
				</PageSection>
				<PageSection id="how-heading" title={t("howHeading")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						{(["key", "quota", "format", "credit"] as const).map((item) => (
							<li key={item}>{t(`how.${item}`)}</li>
						))}
					</ul>
				</PageSection>
				<PageSection id="request-heading" title={t("requestHeading")} intro={t("requestIntro")}>
					<FormIsland locale={locale} namespaces={["ProApi.request"]}>
						<ApiRequestForm />
					</FormIsland>
				</PageSection>
				<PageSection id="optout-heading" title={t("optoutHeading")} intro={t("optoutIntro")}>
					<p>
						<TextLink
							href={getPathname({ href: CONTACT_OPTOUT_PATH, locale })}
							className={`${standaloneLink} text-body`}
						>
							{t("optoutLink")}
						</TextLink>
					</p>
				</PageSection>
			</PageFrame>
		</PublicPage>
	);
}

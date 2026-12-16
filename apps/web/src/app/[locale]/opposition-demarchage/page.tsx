import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageFrame, PageSection } from "~/components/page-frame";
import { PageGraph } from "~/components/page-graph";
import { FormIsland } from "~/components/pro-api/form-island";
import { OptoutForm } from "~/components/pro-api/optout-form";
import { PublicPage } from "~/components/public-page";
import { Trail, type TrailItem } from "~/components/trail";
import { marketOf } from "~/i18n/locales";
import { localeOf } from "~/lib/institutional";
import { CONTACT_OPTOUT_PATH } from "~/lib/pro-api-paths";
import { pageMetadata } from "~/lib/seo";

// Static, and switched off by the proxy, as /api is.
export const ensureStatic = "navigation";

type Props = PageProps<"/[locale]/opposition-demarchage">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const locale = await localeOf(params);
	// Our commercial contacts are in France only, and so is this form.
	if (marketOf(locale) !== "FR") notFound();
	const t = await getTranslations({ locale, namespace: "ProApi.optout" });
	return pageMetadata({
		locale,
		href: CONTACT_OPTOUT_PATH,
		title: t("metaTitle"),
		description: t("metaDescription"),
		indexable: true,
	});
}

/** The form to object to commercial contact, readable on its own: a message may link to it. */
export default async function ContactOptoutPage({ params }: Props) {
	const locale = await localeOf(params);
	if (marketOf(locale) !== "FR") notFound();
	setRequestLocale(locale);
	const t = await getTranslations({ locale, namespace: "ProApi.optout" });
	const trail: TrailItem[] = [{ label: t("title"), href: CONTACT_OPTOUT_PATH }];
	return (
		<PublicPage locale={locale} href={CONTACT_OPTOUT_PATH}>
			<PageGraph
				locale={locale}
				href={CONTACT_OPTOUT_PATH}
				name={t("title")}
				description={t("metaDescription")}
				trail={trail}
			/>
			<PageFrame
				trail={<Trail locale={locale} items={trail} />}
				title={t("title")}
				lead={t("lead")}
			>
				<PageSection id="form-heading" title={t("formHeading")}>
					<FormIsland locale={locale} namespaces={["ProApi.optoutForm", "ProApi.optoutFields"]}>
						<OptoutForm />
					</FormIsland>
				</PageSection>
				<PageSection id="after-heading" title={t("afterHeading")}>
					<ul className="flex max-w-[65ch] list-disc flex-col gap-2 ps-6 text-body text-ink">
						{(["kept", "page", "account"] as const).map((item) => (
							<li key={item}>{t(`after.${item}`)}</li>
						))}
					</ul>
				</PageSection>
			</PageFrame>
		</PublicPage>
	);
}

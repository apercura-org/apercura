import { setRequestLocale } from "next-intl/server";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";

export const ensureStatic = "navigation";

export function generateMetadata({ params }: PageProps<"/[locale]/confidentialite">) {
	return legalPageMetadata(params, "privacy");
}

/**
 * The privacy notice of the market (GDPR art. 13, 14 and 21, or the market's own law): the
 * controller, each processing, its sources, recipients, transfers, rights and the objection
 * process. Draft until the legal review; the facts come from `LEGAL_*`.
 */
export default async function PrivacyPage({ params }: PageProps<"/[locale]/confidentialite">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	return <LegalPage locale={locale} kind="privacy" />;
}

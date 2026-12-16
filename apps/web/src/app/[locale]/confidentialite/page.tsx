import { setRequestLocale } from "next-intl/server";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";
import { type ModulesParams, modulesOf } from "~/lib/public-modules";

export const ensureStatic = "navigation";

type Props = { params: ModulesParams };

export function generateMetadata({ params }: Props) {
	return legalPageMetadata(params, "privacy");
}

/**
 * The privacy notice of the market (GDPR art. 13, 14 and 21, or the market's own law): the
 * controller, each processing, its sources, recipients, transfers, rights and the objection
 * process. Draft until the legal review; the facts come from `LEGAL_*`.
 */
export default async function PrivacyPage({ params }: Props) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const modules = modulesOf((await params).modules);
	return <LegalPage locale={locale} kind="privacy" modules={modules} />;
}

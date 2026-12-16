import { setRequestLocale } from "next-intl/server";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";
import { type ModulesParams, modulesOf } from "~/lib/public-modules";

export const ensureStatic = "navigation";

type Props = { params: ModulesParams };

export function generateMetadata({ params }: Props) {
	return legalPageMetadata(params, "terms");
}

/**
 * The terms of use of the market, for patients and practitioners. Draft until the legal review:
 * the publisher and dates come from `LEGAL_*`, and France's conventionnement notice (order of
 * 30 May 2018, art. 5) stays a visible placeholder until the reviewed wording replaces it.
 */
export default async function TermsPage({ params }: Props) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	const modules = modulesOf((await params).modules);
	return <LegalPage locale={locale} kind="terms" modules={modules} />;
}

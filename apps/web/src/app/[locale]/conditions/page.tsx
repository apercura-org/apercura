import { setRequestLocale } from "next-intl/server";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";

export const ensureStatic = "navigation";

export function generateMetadata({ params }: PageProps<"/[locale]/conditions">) {
	return legalPageMetadata(params, "terms");
}

/**
 * The terms of use of the market, for patients and practitioners. Draft until the legal review:
 * the publisher and dates come from `LEGAL_*`, and France's conventionnement notice (order of
 * 30 May 2018, art. 5) stays a visible placeholder until the reviewed wording replaces it.
 */
export default async function TermsPage({ params }: PageProps<"/[locale]/conditions">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	return <LegalPage locale={locale} kind="terms" />;
}

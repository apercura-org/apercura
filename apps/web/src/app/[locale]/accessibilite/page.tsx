import { setRequestLocale } from "next-intl/server";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";

export const ensureStatic = "navigation";

export function generateMetadata({ params }: PageProps<"/[locale]/accessibilite">) {
	return legalPageMetadata(params, "accessibility");
}

/**
 * The accessibility statement of the market. France's is the interim RGAA 4.1 statement:
 * partially conforming on the strength of a self-assessment and automated tests
 * (docs/accessibility/rgaa-self-assessment.md), the manual audit in progress.
 */
export default async function AccessibilityPage({ params }: PageProps<"/[locale]/accessibilite">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	return <LegalPage locale={locale} kind="accessibility" />;
}

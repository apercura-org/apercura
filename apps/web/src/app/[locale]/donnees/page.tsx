import { setRequestLocale } from "next-intl/server";
import { LegalForm } from "~/components/legal-forms";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";

export const ensureStatic = "navigation";
/**
 * The response status (404, 308) is decided from the URL before anything
 * renders, so the page blocks on its params by design instead of streaming a
 * shell: a late notFound() inside Suspense would answer 200.
 */
export const instant = false;

export function generateMetadata({ params }: PageProps<"/[locale]/donnees">) {
	return legalPageMetadata(params, "data");
}

/**
 * Data and sources of the market: the dates of the last import, every source with its licence
 * and attribution, what is covered, and the report and removal forms.
 */
export default async function DataPage({ params }: PageProps<"/[locale]/donnees">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	return <LegalPage locale={locale} kind="data" Form={LegalForm} />;
}

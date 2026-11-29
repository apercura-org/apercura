import { setRequestLocale } from "next-intl/server";
import { LegalPage, legalPageMetadata } from "~/components/legal-page";
import { localeOf } from "~/lib/institutional";

export const ensureStatic = "navigation";

export function generateMetadata({ params }: PageProps<"/[locale]/mentions-legales">) {
	return legalPageMetadata(params, "legal");
}

/**
 * The legal notice, written for each market's law (France: LCEN art. 6 III; Austria: ECG § 5 and
 * MedienG § 25; the UK: the Electronic Commerce Regulations 2002, reg. 6…), from the market's
 * module in lib/legal/markets. The legal entity does not exist yet: its facts come from the
 * `LEGAL_*` configuration and print as `{{…}}` placeholders until then.
 */
export default async function LegalNoticePage({ params }: PageProps<"/[locale]/mentions-legales">) {
	const locale = await localeOf(params);
	setRequestLocale(locale);
	return <LegalPage locale={locale} kind="legal" />;
}

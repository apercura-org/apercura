import { isLocumProfession, LOCUM_RULES } from "@apercura/core/locum";
import { getTranslations } from "next-intl/server";
import { PageSection } from "~/components/page-frame";
import type { Locale } from "~/i18n/routing";

/**
 * What each profession's code of conduct asks for around a replacement, with the text each step
 * comes from. Rendered on the server: the sentences never join the page's client messages.
 */
export async function BeforeYouStart({
	locale,
	professionCode,
}: {
	locale: Locale;
	professionCode: string;
}) {
	if (!isLocumProfession(professionCode)) return null;
	const t = await getTranslations({ locale, namespace: "LocumRules" });
	return (
		<PageSection id="locum-rules" title={t("heading")}>
			<ul className="flex max-w-[70ch] flex-col gap-4">
				{LOCUM_RULES[professionCode].map((rule) => (
					<li key={rule.key} className="flex flex-col gap-1">
						<span className="text-body text-ink">{t(`rules.${rule.key as "doctorCouncil"}`)}</span>
						<span className="text-meta text-ink-muted">
							{rule.source
								? t(`sources.${rule.source}`)
								: t("sources.code", { articles: rule.articles.join(", ") })}
						</span>
					</li>
				))}
			</ul>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("disclaimer")}</p>
		</PageSection>
	);
}

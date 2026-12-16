import {
	isLocumProfession,
	LOCUM_RULES,
	STUDENT_RULES,
	studentsMayReplace,
} from "@apercura/core/locum";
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
	student = false,
}: {
	locale: Locale;
	professionCode: string;
	/** The locum is a student: what their council must allow comes first. */
	student?: boolean;
}) {
	if (!isLocumProfession(professionCode)) return null;
	const t = await getTranslations({ locale, namespace: "LocumRules" });
	const rules = [
		...(student && studentsMayReplace(professionCode) ? STUDENT_RULES[professionCode] : []),
		...LOCUM_RULES[professionCode],
	];
	return (
		<PageSection id="locum-rules" title={t("heading")}>
			<ul className="flex max-w-[70ch] flex-col gap-4">
				{rules.map((rule) => (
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

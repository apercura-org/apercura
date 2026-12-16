import { isLocumProfession } from "@apercura/core/locum";
import { type OpeningKind, openingRules } from "@apercura/core/openings";
import { getTranslations } from "next-intl/server";
import { PageSection } from "~/components/page-frame";
import type { Locale } from "~/i18n/routing";

/**
 * What the texts ask of the contract that follows, where an official page confirmed it for this
 * kind and this profession; nothing otherwise. Rendered on the server: the sentences never join
 * the page's client messages.
 */
export async function OpeningRules({
	locale,
	professionCode,
	kind,
}: {
	locale: Locale;
	professionCode: string;
	kind: OpeningKind;
}) {
	const rules = isLocumProfession(professionCode) ? openingRules(professionCode, kind) : [];
	if (rules.length === 0) return null;
	const t = await getTranslations({ locale, namespace: "OpeningRules" });
	return (
		<PageSection id="opening-rules" title={t("heading")}>
			<ul className="flex max-w-[70ch] flex-col gap-4">
				{rules.map((rule) => (
					<li key={rule.key} className="flex flex-col gap-1">
						<span className="text-body text-ink">{t(`rules.${rule.key}`)}</span>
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

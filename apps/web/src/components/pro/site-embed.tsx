"use client";

import { Radio, RadioGroup } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LOCALE_TAGS } from "~/i18n/locales";
import type { WidgetTheme } from "~/lib/widget";
import type { SiteEmbed } from "~/server/widget";
import { CopyField } from "./copy-field";

// Not ~/lib/widget's own list: its palette would join the scripts every public page loads.
const THEMES = ["light", "dark", "auto"] as const satisfies readonly WidgetTheme[];

/** Exactly what the snippet puts on the practitioner's site, in the language of its visitors. */
function Preview({ html, lang }: { html: string; lang: string }) {
	const t = useTranslations("Share");
	return (
		<div className="flex flex-col gap-2">
			<p className="text-meta text-ink-muted">{t("badgePreview")}</p>
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own snippet, every value escaped (~/lib/widget). */}
			<div lang={lang} dangerouslySetInnerHTML={{ __html: html }} />
		</div>
	);
}

/** The button and the card to paste on a web site, each with its preview. */
export function SiteEmbedKit({ embed }: { embed: SiteEmbed }) {
	const t = useTranslations("Share");
	const tTheme = useTranslations("Site.theme");
	// Most practice sites have a light theme only, whatever their visitor's device prefers.
	const [theme, setTheme] = useState<WidgetTheme>("light");
	const lang = LOCALE_TAGS[embed.locale];
	const { button } = embed;
	const card = embed.cards[theme];
	return (
		<>
			<section aria-labelledby="share-site-button" className="flex flex-col gap-4">
				<h3 id="share-site-button" className="type-subtitle text-ink">
					{t("site.buttonHeading")}
				</h3>
				<p className="text-body text-ink">{t("site.buttonLead")}</p>
				<Preview html={button} lang={lang} />
				<CopyField
					label={t("site.buttonCode")}
					description={t("site.hint")}
					value={button}
					multiline
				/>
			</section>
			<section aria-labelledby="share-site-card" className="flex flex-col gap-4">
				<h3 id="share-site-card" className="type-subtitle text-ink">
					{t("site.cardHeading")}
				</h3>
				<p className="text-body text-ink">{t("site.cardLead")}</p>
				<RadioGroup
					label={t("site.theme")}
					value={theme}
					onChange={(value) => setTheme(THEMES.find((item) => item === value) ?? "light")}
				>
					{THEMES.map((value) => (
						<Radio key={value} value={value}>
							{value === "auto" ? t("site.themeAuto") : tTheme(value)}
						</Radio>
					))}
				</RadioGroup>
				<Preview html={card} lang={lang} />
				<CopyField label={t("site.cardCode")} description={t("site.hint")} value={card} multiline />
			</section>
		</>
	);
}

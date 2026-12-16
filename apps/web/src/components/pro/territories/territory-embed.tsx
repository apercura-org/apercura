"use client";

import { Radio, RadioGroup } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { WidgetTheme } from "~/lib/widget";
import type { TerritoryEmbed } from "~/server/territories/widget";
import { CopyField } from "../copy-field";

// Not ~/lib/widget's own list: its palette would join the page's scripts.
const THEMES = ["light", "dark", "auto"] as const satisfies readonly WidgetTheme[];

/** The link and the frame a territory pastes on its own site, with the frame as it will be. */
export function TerritoryEmbedKit({ embed }: { embed: TerritoryEmbed }) {
	const t = useTranslations("Territories.manage");
	const tTheme = useTranslations("Site.theme");
	const [theme, setTheme] = useState<WidgetTheme>("light");
	const frame = embed.frames[theme];
	return (
		<div className="flex flex-col gap-6">
			<CopyField label={t("embedLink")} value={embed.link} multiline />
			<RadioGroup
				label={t("embedTheme")}
				value={theme}
				onChange={(value) => setTheme(THEMES.find((item) => item === value) ?? "light")}
			>
				{THEMES.map((value) => (
					<Radio key={value} value={value}>
						{value === "auto" ? t("embedThemeAuto") : tTheme(value)}
					</Radio>
				))}
			</RadioGroup>
			<CopyField label={t("embedFrame")} value={frame} multiline />
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own snippet, every value escaped (~/lib/widget). */}
			<div lang={embed.lang} dangerouslySetInnerHTML={{ __html: frame }} />
		</div>
	);
}

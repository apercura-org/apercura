"use client";

import { PROFILE_LANGUAGES } from "@apercura/core";
import { Checkbox } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { EditorSection } from "./editor-section";

/** The languages spoken at the practice, one checkbox each. */
export function EditorLanguages({
	languages,
	onLanguages,
	visibility,
}: {
	languages: string[];
	onLanguages: Dispatch<SetStateAction<string[]>>;
	/** The switch that shows or hides the languages on the page. */
	visibility: ReactNode;
}) {
	const t = useTranslations("Editor");
	const tProfile = useTranslations("Profile");
	return (
		<EditorSection id="editor-languages" title={t("languages.title")} aside={visibility}>
			<fieldset className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
				<legend className="sr-only">{t("languages.title")}</legend>
				{PROFILE_LANGUAGES.map((code) => (
					<Checkbox
						key={code}
						isSelected={languages.includes(code)}
						onChange={(selected) =>
							onLanguages((current) =>
								selected ? [...current, code] : current.filter((item) => item !== code),
							)
						}
					>
						{tProfile(`languages.${code}`)}
					</Checkbox>
				))}
			</fieldset>
		</EditorSection>
	);
}

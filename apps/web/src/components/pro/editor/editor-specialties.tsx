"use client";

import { type DeclaredSpecialty, declaredSpecialtiesOf } from "@apercura/core";
import { Checkbox } from "@apercura/ui";
import { useTranslations } from "next-intl";
import type { Dispatch, SetStateAction } from "react";
import { EditorSection } from "./editor-section";

/**
 * The specialties a practitioner declares, one checkbox each, from their profession's closed
 * list (psychologists, osteopaths): never free text, so the page prints them in its reader's
 * language. Nothing for the professions without a list.
 */
export function EditorSpecialties({
	professionCode,
	expertises,
	onExpertises,
}: {
	professionCode: string;
	expertises: DeclaredSpecialty[];
	onExpertises: Dispatch<SetStateAction<DeclaredSpecialty[]>>;
}) {
	const t = useTranslations("Editor");
	const tProfile = useTranslations("Profile");
	const choices = declaredSpecialtiesOf(professionCode);
	if (choices.length === 0) return null;
	return (
		<EditorSection
			id="editor-specialties"
			title={t("specialties.title")}
			lead={t("specialties.lead")}
		>
			<fieldset className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
				<legend className="sr-only">{t("specialties.title")}</legend>
				{choices.map((code) => (
					<Checkbox
						key={code}
						isSelected={expertises.includes(code)}
						onChange={(selected) =>
							onExpertises((current) =>
								selected ? [...current, code] : current.filter((item) => item !== code),
							)
						}
					>
						{tProfile(`expertise.${code}`)}
					</Checkbox>
				))}
			</fieldset>
		</EditorSection>
	);
}

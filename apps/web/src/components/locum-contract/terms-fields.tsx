"use client";

import { ABSENCE_REASONS, type ContractProfession } from "@apercura/core/locum/contract";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { CONTRACT_FIELDS, mayRestrictInstallation, needsReason } from "~/lib/locum-contract-fields";
import { FieldGroup, SelectBox, TextBox, Tick } from "./fields";
import type { Problem, Problems, TermsValues } from "./terms-values";

/** The sentence of a refused field. */
export function useProblemText() {
	const t = useTranslations("LocumContract.form.errors");
	return (problem: Problem | null | undefined) => (problem ? t(problem) : undefined);
}

/**
 * The terms of a replacement contract: the same fields for the practice's draft and the public
 * generator. The optional clauses are the ones the person ticks, and the contract marks them so.
 */
export function TermsFields({
	profession,
	values,
	problems,
	onChange,
}: {
	profession: ContractProfession;
	values: TermsValues;
	/** Empty until the form was submitted once. */
	problems: Problems<keyof TermsValues>;
	onChange: (change: Partial<TermsValues>) => void;
}) {
	const t = useTranslations("LocumContract.form");
	const problemText = useProblemText();
	const id = useId();
	const field = (name: keyof TermsValues) => ({
		id: `${id}-${name}`,
		error: problemText(problems[name]),
	});
	const parties = [
		{ value: "practice", label: t("byPractice") },
		{ value: "locum", label: t("byLocum") },
	] as const;

	return (
		<>
			{needsReason(profession) ? (
				<FieldGroup legend={t("reasonLegend")}>
					<SelectBox
						{...field("absenceReason")}
						label={t("reason")}
						hint={t("reasonHint")}
						value={values.absenceReason}
						onChange={(absenceReason) => onChange({ absenceReason })}
						options={[
							{ value: "", label: t("choose") },
							...ABSENCE_REASONS.map((value) => ({ value, label: t(`reasons.${value}`) })),
						]}
					/>
				</FieldGroup>
			) : null}

			<FieldGroup legend={t("feesLegend")} hint={t("feesHint")}>
				<SelectBox
					{...field("collectedBy")}
					label={t("collectedBy")}
					value={values.collectedBy}
					onChange={(collectedBy) => onChange({ collectedBy })}
					options={parties}
				/>
				<TextBox
					{...field("retrocession")}
					label={t("retrocession")}
					hint={t("retrocessionHint")}
					inputMode="decimal"
					value={values.retrocession}
					onChange={(retrocession) => onChange({ retrocession })}
				/>
				<TextBox
					{...field("dailyMinimum")}
					label={t("dailyMinimum")}
					hint={t("dailyMinimumHint")}
					inputMode="decimal"
					value={values.dailyMinimum}
					onChange={(dailyMinimum) => onChange({ dailyMinimum })}
				/>
				<SelectBox
					{...field("travelAllowances")}
					label={t("travel")}
					value={values.travelAllowances}
					onChange={(travelAllowances) => onChange({ travelAllowances })}
					options={[
						{ value: "locum", label: t("travelLocum") },
						{ value: "shared", label: t("travelShared") },
					]}
				/>
				<TextBox
					{...field("paymentDays")}
					label={t("paymentDays")}
					hint={t("upToDays", { max: CONTRACT_FIELDS.paymentDays })}
					inputMode="numeric"
					value={values.paymentDays}
					onChange={(paymentDays) => onChange({ paymentDays })}
				/>
			</FieldGroup>

			<FieldGroup legend={t("equipmentLegend")}>
				<TextBox
					{...field("equipment")}
					label={t("equipment")}
					hint={t("equipmentHint")}
					multiline
					maxLength={CONTRACT_FIELDS.equipment}
					value={values.equipment}
					onChange={(equipment) => onChange({ equipment })}
				/>
			</FieldGroup>

			<FieldGroup legend={t("optionalLegend")} hint={t("optionalHint")}>
				<Tick
					label={t("notice")}
					checked={values.notice}
					onChange={(notice) => onChange({ notice })}
				/>
				{values.notice ? (
					<TextBox
						{...field("noticeDays")}
						label={t("noticeDays")}
						hint={t("upToDays", { max: CONTRACT_FIELDS.noticeDays })}
						inputMode="numeric"
						value={values.noticeDays}
						onChange={(noticeDays) => onChange({ noticeDays })}
					/>
				) : null}
				{mayRestrictInstallation(profession) ? (
					<>
						<Tick
							label={t("restriction")}
							hint={t("restrictionHint")}
							checked={values.restriction}
							onChange={(restriction) => onChange({ restriction })}
						/>
						{values.restriction ? (
							<>
								<TextBox
									{...field("restrictionMonths")}
									label={t("restrictionMonths")}
									hint={t("upToMonths", { max: CONTRACT_FIELDS.nonInstallationMonths })}
									inputMode="numeric"
									value={values.restrictionMonths}
									onChange={(restrictionMonths) => onChange({ restrictionMonths })}
								/>
								<TextBox
									{...field("restrictionArea")}
									label={t("restrictionArea")}
									hint={t("restrictionAreaHint")}
									maxLength={CONTRACT_FIELDS.area}
									value={values.restrictionArea}
									onChange={(restrictionArea) => onChange({ restrictionArea })}
								/>
							</>
						) : null}
					</>
				) : (
					<Tick
						label={t("waiver")}
						hint={t(profession === "60" ? "waiverHintNurse" : "waiverHintPhysio")}
						checked={values.waiver}
						onChange={(waiver) => onChange({ waiver })}
					/>
				)}
			</FieldGroup>
		</>
	);
}

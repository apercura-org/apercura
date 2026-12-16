import { hasMarkup } from "@apercura/core";
import type {
	AbsenceReason,
	ContractProfession,
	ContractSide,
	ContractTerms,
} from "@apercura/core/locum/contract";
import { parseAmountCents, parseShareBps } from "@apercura/core/retrocession";
import { CONTRACT_FIELDS, mayRestrictInstallation, needsReason } from "~/lib/locum-contract-fields";

/** The terms as typed. An optional clause is one the person ticked, then filled in. */
export interface TermsValues {
	collectedBy: ContractSide;
	retrocession: string;
	dailyMinimum: string;
	paymentDays: string;
	travelAllowances: ContractTerms["travelAllowances"];
	equipment: string;
	absenceReason: AbsenceReason | "";
	notice: boolean;
	noticeDays: string;
	restriction: boolean;
	restrictionMonths: string;
	restrictionArea: string;
	waiver: boolean;
}

/** Why a field is refused: the key of its sentence (`LocumContract.form.errors`). */
export type Problem = "required" | "invalid" | "tooLarge" | "markup";
export type Problems<Field extends string> = Partial<Record<Field, Problem>>;

/** A figure as a French form shows it. */
const typed = (value: number | null | undefined) =>
	value == null ? "" : String(value).replace(".", ",");

/** The form's start: what was agreed on with the replacement, or the contract it changes. */
export function termsValues(
	terms: {
		[Term in keyof ContractTerms]?: ContractTerms[Term] | null;
	},
): TermsValues {
	return {
		collectedBy: terms.collectedBy ?? "practice",
		retrocession: typed(terms.retrocessionPercent),
		dailyMinimum: typed(terms.dailyMinimumCents == null ? null : terms.dailyMinimumCents / 100),
		paymentDays: typed(terms.paymentDays),
		travelAllowances: terms.travelAllowances ?? "locum",
		equipment: terms.equipment ?? "",
		absenceReason: terms.absenceReason ?? "",
		notice: terms.noticeDays != null,
		noticeDays: typed(terms.noticeDays),
		restriction: terms.nonInstallation != null,
		restrictionMonths: typed(terms.nonInstallation?.months),
		restrictionArea: terms.nonInstallation?.area ?? "",
		waiver: terms.installationWaiver ?? false,
	};
}

/** What is wrong with a short text, if anything. */
export function textProblem(text: string, required = true): Problem | null {
	if (text.trim() === "") return required ? "required" : null;
	return hasMarkup(text) ? "markup" : null;
}

const REASONS = { empty: "required", invalid: "invalid", too_large: "tooLarge" } as const;

/** The terms to send, or the problem of each field. The server checks all of it again. */
export function readTerms(
	profession: ContractProfession,
	values: TermsValues,
): { terms: ContractTerms | null; problems: Problems<keyof TermsValues> } {
	const problems: Problems<keyof TermsValues> = {};
	const figure = (
		field: keyof TermsValues,
		parsed: ReturnType<typeof parseAmountCents>,
	): number => {
		if (parsed.ok) return parsed.value;
		problems[field] = REASONS[parsed.reason];
		return 0;
	};
	const whole = (field: keyof TermsValues, text: string, max: number): number => {
		const plain = text.trim();
		if (plain === "") problems[field] = "required";
		else if (!/^\d{1,6}$/.test(plain) || Number(plain) === 0) problems[field] = "invalid";
		else if (Number(plain) > max) problems[field] = "tooLarge";
		return Number(plain);
	};
	const text = (field: keyof TermsValues, value: string): string => {
		const problem = textProblem(value);
		if (problem) problems[field] = problem;
		return value;
	};

	if (needsReason(profession) && !values.absenceReason) problems.absenceReason = "required";
	const restricts = mayRestrictInstallation(profession);
	const terms: ContractTerms = {
		collectedBy: values.collectedBy,
		retrocessionPercent: figure("retrocession", parseShareBps(values.retrocession)) / 100,
		dailyMinimumCents:
			values.dailyMinimum.trim() === ""
				? null
				: figure("dailyMinimum", parseAmountCents(values.dailyMinimum)),
		paymentDays: whole("paymentDays", values.paymentDays, CONTRACT_FIELDS.paymentDays),
		travelAllowances: values.travelAllowances,
		equipment: text("equipment", values.equipment),
		absenceReason: values.absenceReason || null,
		noticeDays: values.notice
			? whole("noticeDays", values.noticeDays, CONTRACT_FIELDS.noticeDays)
			: null,
		nonInstallation:
			restricts && values.restriction
				? {
						months: whole(
							"restrictionMonths",
							values.restrictionMonths,
							CONTRACT_FIELDS.nonInstallationMonths,
						),
						area: text("restrictionArea", values.restrictionArea),
					}
				: null,
		installationWaiver: !restricts && values.waiver,
	};
	if (terms.dailyMinimumCents === 0 && !problems.dailyMinimum) problems.dailyMinimum = "invalid";
	return { terms: Object.keys(problems).length > 0 ? null : terms, problems };
}

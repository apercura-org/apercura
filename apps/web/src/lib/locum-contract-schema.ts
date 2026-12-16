/**
 * Validation of the replacement contract's form, shared by the client (inline errors) and the
 * server (the only one trusted). Every text is plain text, limited in length, refused with markup.
 */
import { isValidRpps } from "@apercura/core";
import { DAY_PARTS, MAX_MISSION_DAYS } from "@apercura/core/locum";
import {
	ABSENCE_REASONS,
	CONTRACT_PROFESSIONS,
	CONTRACT_SIDES,
	type ContractContent,
	type ContractProfession,
	type ContractTerms,
} from "@apercura/core/locum/contract";
import { z } from "zod";
import {
	CONTRACT_FIELDS,
	licenceEndsBefore,
	mayBeStudent,
	mayRestrictInstallation,
	needsReason,
} from "./locum-contract-fields";
import { LOCUM_FIELDS } from "./locum-schema";
import { plainText } from "./profile-schema";

const required = (max: number) =>
	plainText(max).refine((value) => value.length > 0, { message: "required" });
const wholeNumber = (max: number) => z.number().int().min(1).max(max);

/** What a party types about itself. */
export const contractDetailsSchema = z.object({
	address: required(CONTRACT_FIELDS.address),
	council: required(CONTRACT_FIELDS.council),
});
export type ContractDetails = z.output<typeof contractDetailsSchema>;

export const contractTermsSchema = z.object({
	collectedBy: z.enum(CONTRACT_SIDES),
	retrocessionPercent: z.number().min(0).max(100).multipleOf(0.01),
	dailyMinimumCents: wholeNumber(LOCUM_FIELDS.dailyMinimum * 100).nullable(),
	paymentDays: wholeNumber(CONTRACT_FIELDS.paymentDays),
	travelAllowances: z.enum(["locum", "shared"]),
	equipment: required(CONTRACT_FIELDS.equipment),
	absenceReason: z.enum(ABSENCE_REASONS).nullable(),
	noticeDays: wholeNumber(CONTRACT_FIELDS.noticeDays).nullable(),
	nonInstallation: z
		.object({
			months: wholeNumber(CONTRACT_FIELDS.nonInstallationMonths),
			area: required(CONTRACT_FIELDS.area),
		})
		.nullable(),
	installationWaiver: z.boolean(),
});

/**
 * The terms as this profession's contract has them, or null when one it requires is missing. A
 * choice the profession does not have is dropped, whatever was posted.
 */
export function termsFor(
	profession: ContractProfession,
	terms: ContractTerms,
): ContractTerms | null {
	if (needsReason(profession) && !terms.absenceReason) return null;
	const restricts = mayRestrictInstallation(profession);
	return {
		...terms,
		absenceReason: needsReason(profession) ? terms.absenceReason : null,
		nonInstallation: restricts ? terms.nonInstallation : null,
		installationWaiver: !restricts && terms.installationWaiver,
	};
}

/** The practice's side of a contract: its own details and the terms. The rest is the engagement's. */
export const contractDraftSchema = z.object({
	details: contractDetailsSchema,
	terms: contractTermsSchema,
});
export type ContractDraft = z.output<typeof contractDraftSchema>;

export const changeRequestSchema = required(CONTRACT_FIELDS.changeRequest);

const postedPerson = z.object({
	name: plainText(CONTRACT_FIELDS.name),
	rpps: z
		.string()
		.trim()
		.refine((value) => value === "" || isValidRpps(value), { message: "rpps" }),
	address: plainText(CONTRACT_FIELDS.address),
	council: plainText(CONTRACT_FIELDS.council),
});

/** A student gives the last day of their licence, blank or not; anyone else has no such field. */
const postedLocum = postedPerson.extend({
	licenceUntil: z.union([z.literal(""), z.iso.date()]).optional(),
});

/**
 * The public generator's form: everything is typed, and what identifies a person may be left blank
 * ("À compléter" is then printed, to fill in by hand).
 */
export const postedContractSchema = z
	.object({
		profession: z.enum(CONTRACT_PROFESSIONS),
		replaced: postedPerson,
		locum: postedLocum,
		place: required(CONTRACT_FIELDS.address),
		days: z
			.array(z.object({ date: z.iso.date(), part: z.enum(DAY_PARTS) }))
			.min(1)
			.max(MAX_MISSION_DAYS)
			.refine((days) => new Set(days.map((day) => day.date)).size === days.length, {
				message: "duplicate",
			}),
		terms: contractTermsSchema,
	})
	.refine(
		({ profession, locum, days }) =>
			locum.licenceUntil === undefined ||
			(mayBeStudent(profession) && !licenceEndsBefore(locum.licenceUntil, days)),
		{ path: ["locum", "licenceUntil"], message: "licence" },
	)
	.transform((posted, context): ContractContent => {
		const terms = termsFor(posted.profession, posted.terms);
		if (!terms) {
			context.addIssue({
				code: "custom",
				path: ["terms", "absenceReason"],
				message: "required",
			});
			return z.NEVER;
		}
		return { ...posted, terms, amends: null };
	});

/**
 * Validation of the statements of a replacement and of their fee notes, shared by the client
 * (inline errors) and the server (the only one trusted). The only free texts are one short
 * accounting note, the reason of a refusal and the printed names and addresses.
 */
import {
	DAY_PARTS,
	isValidSiren,
	MAX_MISSION_DAYS,
	STATEMENT_DAY_MAX_CENTS,
} from "@apercura/core/locum";
import { FULL_SHARE_BPS } from "@apercura/core/retrocession";
import { z } from "zod";
import { LOCUM_FIELDS } from "./locum-schema";
import { plainText } from "./profile-schema";

/** Longest texts of the forms, printed next to the fields. */
export const STATEMENT_FIELDS = {
	note: 300,
	reason: 300,
	name: 120,
	addressLine: 160,
	town: 80,
	/** Euros, one day. */
	dayAmount: STATEMENT_DAY_MAX_CENTS / 100,
} as const;

const required = (max: number) =>
	plainText(max).refine((value) => value.length > 0, { message: "required" });

const dayAmount = z.number().int().min(0).max(STATEMENT_DAY_MAX_CENTS);
const share = z.number().int().min(0).max(FULL_SHARE_BPS).nullable();

export const statementDataSchema = z.object({
	/** Worked days only: a planned day that was not worked is left out, and not guaranteed. */
	days: z
		.array(z.object({ date: z.iso.date(), feesCents: dayAmount, travelCents: dayAmount }))
		.max(MAX_MISSION_DAYS)
		.refine((days) => new Set(days.map((day) => day.date)).size === days.length),
	locumShareBps: share,
	travelShareBps: share,
	dailyMinimumCents: z
		.number()
		.int()
		.min(1)
		.max(LOCUM_FIELDS.dailyMinimum * 100)
		.nullable(),
	note: plainText(STATEMENT_FIELDS.note)
		.nullable()
		.transform((value) => value || null),
});
export type StatementData = z.output<typeof statementDataSchema>;

/** The days worked before a cancellation; none is an answer too. */
export const workedDaysSchema = z
	.array(z.object({ date: z.iso.date(), part: z.enum(DAY_PARTS) }))
	.max(MAX_MISSION_DAYS);

export const contestReasonSchema = required(STATEMENT_FIELDS.reason);

/** A name and a postal address, as printed on a fee note. */
export const billedPartySchema = z.object({
	name: required(STATEMENT_FIELDS.name),
	addressLine: required(STATEMENT_FIELDS.addressLine),
	postcode: z
		.string()
		.trim()
		.regex(/^\d{5}$/),
	town: required(STATEMENT_FIELDS.town),
});
export type BilledParty = z.output<typeof billedPartySchema>;

export const billingDetailsSchema = billedPartySchema.extend({
	soleTrader: z.boolean(),
	/** Typed with or without spaces. */
	siren: z
		.string()
		.max(20)
		.transform((value) => value.replace(/\s/g, ""))
		.refine(isValidSiren, { message: "siren" }),
});
export type BillingData = z.output<typeof billingDetailsSchema>;

/**
 * The two grounds a fee note can print for not charging VAT, each for one kind of sum. The issuer
 * chooses; any other case (VAT charged, another exemption) is their accountant's to write.
 */
export const VAT_GROUNDS = { locum: "care", practice: "occasional" } as const;
export type VatGround = (typeof VAT_GROUNDS)[keyof typeof VAT_GROUNDS];

export const feeNoteSchema = z.object({
	vat: z.enum([VAT_GROUNDS.locum, VAT_GROUNDS.practice]),
	dueOn: z.iso.date().nullable(),
	client: billedPartySchema,
});
export type FeeNoteData = z.output<typeof feeNoteSchema>;

/** The number of a fee note or a credit note: `RET-0001`, then up without a gap for each issuer. */
export const feeNoteNumber = (number: number) => `RET-${String(number).padStart(4, "0")}`;

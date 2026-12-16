/**
 * Validation of a student's licence request and of its review, shared by the client (inline
 * errors) and the server (the only one trusted).
 */
import { isValidRpps } from "@apercura/core";
import { STUDENT_PROFESSIONS } from "@apercura/core/locum";
import { z } from "zod";
import { plainText } from "./profile-schema";

export const LICENCE_FIELDS = {
	name: 80,
	reason: 500,
	/** A licence lasts a few years at most: a later last day is a typing mistake. */
	yearsAhead: 6,
} as const;

/** How the council confirmed a licence to the administrator. */
export const COUNCIL_CHANNELS = ["phone", "email", "letter", "online"] as const;
export type CouncilChannel = (typeof COUNCIL_CHANNELS)[number];

const name = plainText(LICENCE_FIELDS.name).refine((value) => value.length > 0, {
	message: "required",
});

export const licenceRequestSchema = z.object({
	firstName: name,
	lastName: name,
	professionCode: z.enum(STUDENT_PROFESSIONS),
	/** The profession's own listing, or the specialty of a doctor's licence: checked on the server. */
	listingSlug: z.string().min(1).max(80),
	/** Department of the council that issued it (INSEE code): checked on the server. */
	councilCode: z.string().regex(/^(?:\d{2}|2[AB]|97\d)$/),
	expiresOn: z.iso.date(),
	rpps: z
		.string()
		.max(40)
		.nullable()
		.transform((value) => value?.replace(/\s/g, "") || null)
		.refine((value) => value === null || isValidRpps(value), { message: "rpps" }),
});
export type LicenceRequest = z.output<typeof licenceRequestSchema>;

/** Both facts must have been checked: an approval without them is not an answer. */
export const licenceApprovalSchema = z.object({
	documentChecked: z.literal(true),
	councilChecked: z.literal(true),
	channel: z.enum(COUNCIL_CHANNELS),
	confirmedOn: z.iso.date(),
});
export type LicenceApproval = z.output<typeof licenceApprovalSchema>;

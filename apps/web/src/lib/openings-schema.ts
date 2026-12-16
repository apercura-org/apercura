/**
 * Validation of the openings' forms, shared by the client (inline errors) and the server (the only
 * one trusted). The texts follow the same rules as a mission's: plain, limited, without markup.
 */
import { OPENING_KINDS, statesCosts } from "@apercura/core/openings";
import { z } from "zod";
import { LOCUM_FIELDS } from "./locum-schema";
import { optionalText, plainText } from "./profile-schema";

/** Longest texts and largest numbers of the forms, printed next to the fields. */
export const OPENING_FIELDS = {
	description: LOCUM_FIELDS.description,
	software: LOCUM_FIELDS.missionSoftware,
	message: LOCUM_FIELDS.message,
	/** Euros. */
	monthlyFee: 100_000,
	radiusMin: LOCUM_FIELDS.radiusMin,
	radiusMax: LOCUM_FIELDS.radiusMax,
} as const;

export const openingSchema = z
	.object({
		kind: z.enum(OPENING_KINDS),
		siteId: z.number().int().positive(),
		/** Null: as soon as possible. A month is its first day. */
		available: z
			.object({ from: z.iso.date(), month: z.boolean() })
			.refine(({ from, month }) => !month || from.endsWith("-01"))
			.nullable(),
		daysPerWeek: z.number().min(0.5).max(7).multipleOf(0.5).nullable(),
		description: optionalText(OPENING_FIELDS.description, true),
		software: optionalText(OPENING_FIELDS.software),
		secretariat: z.boolean().nullable(),
		homeVisits: z.boolean().nullable(),
		monthlyFeeCents: z
			.number()
			.int()
			.min(1)
			.max(OPENING_FIELDS.monthlyFee * 100)
			.nullable(),
		feePercent: z.number().min(0).max(100).multipleOf(0.01).nullable(),
		isPublic: z.boolean(),
		/** Asked for a succession only: the other kinds always print the name to members. */
		showName: z.boolean(),
	})
	.refine((data) => data.monthlyFeeCents === null || data.feePercent === null, {
		message: "oneCost",
		path: ["feePercent"],
	})
	.refine(
		(data) => statesCosts(data.kind) || (data.monthlyFeeCents === null && data.feePercent === null),
		{ message: "noCost", path: ["monthlyFeeCents"] },
	);
export type OpeningData = z.output<typeof openingSchema>;

export const answerMessageSchema = plainText(OPENING_FIELDS.message, true).refine(
	(value) => value.length > 0,
	{ message: "required" },
);

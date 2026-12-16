/**
 * Validation of the replacement forms, shared by the client (inline errors) and the server (the
 * only one trusted). Every text is plain text, limited in length and refused with markup.
 */
import { toE164Fr } from "@apercura/core";
import { DAY_PARTS, MAX_MISSION_DAYS } from "@apercura/core/locum";
import { z } from "zod";
import { plainText } from "./profile-schema";

/** Longest texts and largest numbers of the forms, printed next to the fields. */
export const LOCUM_FIELDS = {
	radiusMin: 1,
	radiusMax: 500,
	radiusDefault: 50,
	software: 40,
	softwareCount: 10,
	presentation: 1000,
	title: 120,
	description: 2000,
	missionSoftware: 80,
	patientsPerDay: 200,
	/** Euros. */
	dailyMinimum: 10_000,
	message: 1000,
	cancelReason: 300,
} as const;

const optionalText = (max: number, multiline = false) =>
	plainText(max, multiline)
		.nullable()
		.transform((value) => value || null);

export const locumProfileSchema = z.object({
	basePlaceId: z.number().int().positive().nullable(),
	travelRadiusKm: z.number().int().min(LOCUM_FIELDS.radiusMin).max(LOCUM_FIELDS.radiusMax),
	software: z
		.array(plainText(LOCUM_FIELDS.software).refine((value) => value.length > 0))
		.max(LOCUM_FIELDS.softwareCount)
		.transform((names) => [...new Set(names)]),
	phone: z
		.string()
		.trim()
		.max(20)
		.nullable()
		.transform((value, context) => {
			if (!value) return null;
			const phone = toE164Fr(value);
			if (!phone) {
				context.addIssue({ code: "custom", message: "phone" });
				return z.NEVER;
			}
			return phone;
		}),
	presentation: optionalText(LOCUM_FIELDS.presentation, true),
	active: z.boolean(),
});
export type LocumProfileData = z.output<typeof locumProfileSchema>;

const locumDaySchema = z.object({ date: z.iso.date(), part: z.enum(DAY_PARTS) });

export const missionSchema = z
	.object({
		siteId: z.number().int().positive(),
		title: optionalText(LOCUM_FIELDS.title),
		description: optionalText(LOCUM_FIELDS.description, true),
		retrocessionPercent: z.number().min(0).max(100).multipleOf(0.01).nullable(),
		dailyMinimumCents: z
			.number()
			.int()
			.min(1)
			.max(LOCUM_FIELDS.dailyMinimum * 100)
			.nullable(),
		software: optionalText(LOCUM_FIELDS.missionSoftware),
		patientsPerDay: z.number().int().min(1).max(LOCUM_FIELDS.patientsPerDay).nullable(),
		homeVisits: z.boolean().nullable(),
		secretariat: z.boolean().nullable(),
		housing: z.boolean().nullable(),
		onCall: z.boolean().nullable(),
		days: z.array(locumDaySchema).min(1).max(MAX_MISSION_DAYS),
	})
	.refine((data) => data.retrocessionPercent !== null || data.dailyMinimumCents !== null, {
		message: "rate",
		path: ["retrocessionPercent"],
	});
export type MissionData = z.output<typeof missionSchema>;

export const applicationMessageSchema = optionalText(LOCUM_FIELDS.message, true);
export const cancelReasonSchema = plainText(LOCUM_FIELDS.cancelReason).refine(
	(value) => value.length > 0,
	{ message: "required" },
);

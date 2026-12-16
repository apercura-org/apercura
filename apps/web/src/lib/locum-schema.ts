/**
 * Validation of the replacement forms, shared by the client (inline errors) and the server (the
 * only one trusted). Every text is plain text, limited in length and refused with markup.
 */
import { toE164Fr } from "@apercura/core";
import { DAY_PARTS, MAX_MISSION_DAYS, PROPOSAL_DELAYS_HOURS } from "@apercura/core/locum";
import type { IsoWeekday } from "@apercura/core/time";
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
	/** A message of a conversation, or a report about one. */
	conversationMessage: 2000,
} as const;

/** How far ahead days can be marked as available: a year, the last day included. */
export const AVAILABILITY_DAYS_AHEAD = 365;
/** Locums one proposal may be sent to at once. */
export const PROPOSAL_RECIPIENTS = 20;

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
	/** Practices may find the person from one of their missions. */
	findable: z.boolean(),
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
		/** Whether a student with a licence may take it; nothing for nurses and physiotherapists. */
		acceptsStudents: z.boolean().default(true),
		days: z.array(locumDaySchema).min(1).max(MAX_MISSION_DAYS),
	})
	.refine((data) => data.retrocessionPercent !== null || data.dailyMinimumCents !== null, {
		message: "rate",
		path: ["retrocessionPercent"],
	});
export type MissionData = z.output<typeof missionSchema>;

/** A part of a day, or null to take the mark away. */
const availabilityPart = z.enum(DAY_PARTS).nullable();
export const availabilityDaySchema = z.object({ date: z.iso.date(), part: availabilityPart });
export const availabilityPeriodSchema = z.object({
	from: z.iso.date(),
	to: z.iso.date(),
	weekdays: z
		.array(z.number().int().min(1).max(7))
		.min(1)
		.max(7)
		.transform((days) => [...new Set(days)] as IsoWeekday[]),
	part: availabilityPart,
});

export const proposalSchema = z.object({
	profileIds: z.array(z.uuid()).min(1).max(PROPOSAL_RECIPIENTS),
	delayHours: z.literal([...PROPOSAL_DELAYS_HOURS]),
});

export const applicationMessageSchema = optionalText(LOCUM_FIELDS.message, true);
export const conversationMessageSchema = plainText(LOCUM_FIELDS.conversationMessage, true).refine(
	(value) => value.length > 0,
	{ message: "required" },
);
export const cancelReasonSchema = plainText(LOCUM_FIELDS.cancelReason).refine(
	(value) => value.length > 0,
	{ message: "required" },
);

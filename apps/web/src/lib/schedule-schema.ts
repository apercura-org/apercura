/**
 * Validation of what an owner states about their presence (opening hours, whether they take new
 * patients, absences), shared by the client (inline errors) and the server (the only one
 * trusted), as `profile-schema.ts` for the page's content.
 */
import { NEW_PATIENTS_STATUSES } from "@apercura/core/new-patients";
import {
	absencePeriodProblem,
	checkDayRanges,
	checkOpeningWeek,
	RANGE_KINDS,
	SCHEDULE_LIMITS,
} from "@apercura/core/schedule";
import { z } from "zod";
import { optionalText } from "./profile-schema";

const id = z.number().int().positive().max(2_147_483_647);

/** One range as a form sends it; `kind` left out is by appointment at the place. */
const rangeInput = z.object({
	start: z.string().max(5),
	end: z.string().max(5),
	kind: z.enum(RANGE_KINDS).optional(),
});

export const openingHoursSchema = z.object({
	siteId: id,
	week: z.record(z.string(), z.array(rangeInput).max(12)).transform((value, context) => {
		const { week, problems } = checkOpeningWeek(value);
		for (const { weekday, reason } of problems) {
			context.addIssue({ code: "custom", message: reason, path: [String(weekday)] });
		}
		return problems.length > 0 ? z.NEVER : week;
	}),
	byAppointmentOnly: z.boolean(),
	/** Closed on public holidays; only asked where the market's holidays are known. */
	closesOnHolidays: z.boolean().default(true),
	note: optionalText(SCHEDULE_LIMITS.note),
});
export type OpeningHoursData = z.output<typeof openingHoursSchema>;

export const newPatientsSchema = z
	.object({
		siteId: id,
		/** Null: nothing stated any more. */
		status: z.enum(NEW_PATIENTS_STATUSES).nullable(),
		asFamilyDoctor: z.boolean().nullable(),
	})
	.refine((value) => value.asFamilyDoctor === null || value.status === "open", {
		path: ["asFamilyDoctor"],
	});
export type NewPatientsData = z.output<typeof newPatientsSchema>;

export const absenceSchema = z
	.object({
		/** Null: a new one. */
		id: id.nullable(),
		siteId: id.nullable(),
		startsOn: z.string().max(10),
		endsOn: z.string().max(10),
		note: optionalText(SCHEDULE_LIMITS.note),
		blocksBooking: z.boolean(),
	})
	.superRefine((value, context) => {
		const problem = absencePeriodProblem(value.startsOn, value.endsOn);
		if (problem) context.addIssue({ code: "custom", message: problem, path: ["endsOn"] });
	});
export type AbsenceData = z.output<typeof absenceSchema>;

/** Special hours on one day at one place: no range closes the day. */
export const hoursExceptionSchema = z.object({
	/** Null: a new one. */
	id: id.nullable(),
	siteId: id,
	day: z.string().max(10),
	ranges: z
		.array(rangeInput)
		.max(12)
		.transform((value, context) => {
			const { ranges, problem } = checkDayRanges(value);
			if (problem) context.addIssue({ code: "custom", message: problem, path: [] });
			return ranges ?? z.NEVER;
		}),
	note: optionalText(SCHEDULE_LIMITS.note),
});
export type HoursExceptionData = z.output<typeof hoursExceptionSchema>;

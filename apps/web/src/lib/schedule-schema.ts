/**
 * Validation of what an owner states about their presence (opening hours, whether they take new
 * patients, absences), shared by the client (inline errors) and the server (the only one
 * trusted), as `profile-schema.ts` for the page's content.
 */
import { NEW_PATIENTS_STATUSES } from "@apercura/core/new-patients";
import { absencePeriodProblem, checkOpeningWeek, SCHEDULE_LIMITS } from "@apercura/core/schedule";
import { z } from "zod";
import { optionalText } from "./profile-schema";

const id = z.number().int().positive().max(2_147_483_647);

export const openingHoursSchema = z.object({
	siteId: id,
	week: z
		.record(
			z.string(),
			z.array(z.object({ start: z.string().max(5), end: z.string().max(5) })).max(12),
		)
		.transform((value, context) => {
			const { week, problems } = checkOpeningWeek(value);
			for (const { weekday, reason } of problems) {
				context.addIssue({ code: "custom", message: reason, path: [String(weekday)] });
			}
			return problems.length > 0 ? z.NEVER : week;
		}),
	byAppointmentOnly: z.boolean(),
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

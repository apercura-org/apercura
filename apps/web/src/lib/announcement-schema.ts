/**
 * Validation of an announcement (`/pro/horaires`), shared by the client (inline errors) and the
 * server (the only one trusted), as `schedule-schema.ts` for the absences. The rules themselves are
 * in `@apercura/core/announcements`.
 */
import {
	ANNOUNCEMENT_KINDS,
	ANNOUNCEMENT_LIMITS,
	announcementBodyProblem,
	announcementPeriodProblem,
	normalizeAnnouncementBody,
	normalizeAnnouncementTitle,
} from "@apercura/core/announcements";
import { hasMarkup } from "@apercura/core/profile";
import { z } from "zod";

const id = z.number().int().positive().max(2_147_483_647);

export const announcementSchema = z
	.object({
		/** Null: a new one. */
		id: id.nullable(),
		kind: z.enum(ANNOUNCEMENT_KINDS),
		title: z
			.string()
			.max(ANNOUNCEMENT_LIMITS.title * 2)
			.transform(normalizeAnnouncementTitle)
			.refine((value) => value.length > 0, { message: "required" })
			.refine((value) => value.length <= ANNOUNCEMENT_LIMITS.title, { message: "tooLong" })
			.refine((value) => !hasMarkup(value), { message: "markup" }),
		body: z
			.string()
			.max(ANNOUNCEMENT_LIMITS.body * 2)
			.transform(normalizeAnnouncementBody)
			.refine((value) => value.length > 0, { message: "required" })
			.refine((value) => value.length <= ANNOUNCEMENT_LIMITS.body, { message: "tooLong" })
			.superRefine((value, context) => {
				const problem = announcementBodyProblem(value);
				if (problem) context.addIssue({ code: "custom", message: problem });
			}),
		startsOn: z.string().max(10),
		endsOn: z.string().max(10),
		pinned: z.boolean(),
	})
	.superRefine((value, context) => {
		const problem = announcementPeriodProblem(value.startsOn, value.endsOn);
		if (problem) context.addIssue({ code: "custom", message: problem, path: ["endsOn"] });
	});

export type AnnouncementData = z.output<typeof announcementSchema>;

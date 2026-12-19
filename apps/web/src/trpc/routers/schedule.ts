import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	absenceSchema,
	hoursExceptionSchema,
	newPatientsSchema,
	openingHoursSchema,
} from "~/lib/schedule-schema";
import { refreshNextFree } from "~/server/booking/next-free";
import { practitionerOfOrganization } from "~/server/profile/service";
import {
	deleteAbsence,
	deleteHoursException,
	expireSchedulePages,
	type ScheduleError,
	saveAbsence,
	saveHoursException,
	saveNewPatients,
	saveOpeningHours,
	scheduleEditorData,
} from "~/server/schedule/service";
import { createTRPCRouter, memberProcedure } from "../init";

/** Opening hours and closures are those of a practitioner's page or of a structure's. */
const readPage = memberProcedure({ page: ["read"] }, { of: "any" });
const editPage = memberProcedure({ page: ["update"] }, { of: "any" });
/** Taking new patients is a practitioner's statement alone. */
const editPractice = memberProcedure({ page: ["update"] });

const CODE_FOR: Record<ScheduleError["code"], TRPCError["code"]> = {
	NOT_FOUND: "NOT_FOUND",
	NOT_APPLICABLE: "BAD_REQUEST",
	OVERLAP: "CONFLICT",
	PAST: "BAD_REQUEST",
	TOO_FAR: "BAD_REQUEST",
	TOO_MANY: "BAD_REQUEST",
};

async function scheduleCall<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof Error && error.name === "ScheduleError") {
			const { code } = error as ScheduleError;
			throw new TRPCError({ code: CODE_FOR[code], message: code, cause: error });
		}
		if (error instanceof Error && error.name === "ProfileError") {
			throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND", cause: error });
		}
		throw error;
	}
}

/**
 * Opening hours, whether new patients are taken, and absences. As in the page editor, the
 * practitioner is the one whose page the checked organization owns; a change expires the pages that print it, and an absence moves the
 * next free time with it.
 */
export const scheduleRouter = createTRPCRouter({
	get: readPage.query(({ ctx }) =>
		scheduleCall(async () => {
			const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			return scheduleEditorData(ctx.db(), {
				organizationId: ctx.organizationId,
				practitionerId: id,
				nowMs: (ctx.now ?? Date.now)(),
			});
		}),
	),

	saveHours: editPage.input(openingHoursSchema).mutation(({ ctx, input }) =>
		scheduleCall(async () => {
			const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			await saveOpeningHours(ctx.db(), id, input);
			expireSchedulePages(id);
			return { ok: true as const };
		}),
	),

	saveNewPatients: editPractice.input(newPatientsSchema).mutation(({ ctx, input }) =>
		scheduleCall(async () => {
			const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			await saveNewPatients(ctx.db(), {
				practitionerId: id,
				nowMs: (ctx.now ?? Date.now)(),
				statement: input,
			});
			expireSchedulePages(id);
			return { ok: true as const };
		}),
	),

	saveAbsence: editPage.input(absenceSchema).mutation(({ ctx, input }) =>
		scheduleCall(async () => {
			const practitioner = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			const nowMs = (ctx.now ?? Date.now)();
			const saved = await saveAbsence(ctx.db(), {
				practitionerId: practitioner.id,
				userId: ctx.user.id,
				nowMs,
				absence: input,
			});
			await refreshNextFree(ctx.db(), practitioner.id, nowMs);
			expireSchedulePages(practitioner.id);
			return saved;
		}),
	),

	// A day closed by an exception offers no online booking: the next free time moves with it.
	saveException: editPage.input(hoursExceptionSchema).mutation(({ ctx, input }) =>
		scheduleCall(async () => {
			const practitioner = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			const nowMs = (ctx.now ?? Date.now)();
			const saved = await saveHoursException(ctx.db(), {
				practitionerId: practitioner.id,
				nowMs,
				exception: input,
			});
			await refreshNextFree(ctx.db(), practitioner.id, nowMs);
			expireSchedulePages(practitioner.id);
			return saved;
		}),
	),

	deleteException: editPage
		.input(z.object({ id: z.number().int().positive() }))
		.mutation(({ ctx, input }) =>
			scheduleCall(async () => {
				const practitioner = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
				await deleteHoursException(ctx.db(), practitioner.id, input.id);
				await refreshNextFree(ctx.db(), practitioner.id, (ctx.now ?? Date.now)());
				expireSchedulePages(practitioner.id);
				return { ok: true as const };
			}),
		),

	deleteAbsence: editPage
		.input(z.object({ id: z.number().int().positive() }))
		.mutation(({ ctx, input }) =>
			scheduleCall(async () => {
				const practitioner = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
				await deleteAbsence(ctx.db(), practitioner.id, input.id);
				await refreshNextFree(ctx.db(), practitioner.id, (ctx.now ?? Date.now)());
				expireSchedulePages(practitioner.id);
				return { ok: true as const };
			}),
		),
});

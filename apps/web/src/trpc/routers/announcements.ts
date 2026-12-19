import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { announcementSchema } from "~/lib/announcement-schema";
import { ANNOUNCEMENT_EDIT_LIMIT, announcementsEnabled } from "~/server/announcements/config";
import {
	type AnnouncementError,
	announcementsEditorData,
	deleteAnnouncement,
	expireAnnouncementPages,
	saveAnnouncement,
} from "~/server/announcements/service";
import { practitionerOfOrganization } from "~/server/profile/service";
import { createTRPCRouter, memberProcedure } from "../init";

/**
 * With the page's permissions, as the opening hours and absences (`schedule`). A practice's page
 * alone: a structure's establishment page has none yet. With the feature off, nothing here.
 */
const readPage = memberProcedure({ page: ["read"] }).use(({ next }) => {
	if (!announcementsEnabled()) throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND" });
	return next();
});
const editPage = memberProcedure({ page: ["update"] }).use(async ({ ctx, next }) => {
	if (!announcementsEnabled()) throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND" });
	// Rate-limited per practice, on top of the per-user limit of every signed-in procedure.
	if (!(await ctx.rateLimit(`announcement:${ctx.organizationId}`, ANNOUNCEMENT_EDIT_LIMIT))) {
		throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
	}
	return next();
});

const CODE_FOR: Record<AnnouncementError["code"], TRPCError["code"]> = {
	NOT_FOUND: "NOT_FOUND",
	PAST: "BAD_REQUEST",
	TOO_MANY: "BAD_REQUEST",
};

async function announcementCall<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof Error && error.name === "AnnouncementError") {
			const { code } = error as AnnouncementError;
			throw new TRPCError({ code: CODE_FOR[code], message: code, cause: error });
		}
		if (error instanceof Error && error.name === "ProfileError") {
			throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND", cause: error });
		}
		throw error;
	}
}

/**
 * The announcements of the page the checked organization owns. A change expires the pages that
 * print them, the practitioner's page and its practice site.
 */
export const announcementsRouter = createTRPCRouter({
	get: readPage.query(({ ctx }) =>
		announcementCall(async () => {
			const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			return announcementsEditorData(ctx.db(), {
				practitionerId: id,
				nowMs: (ctx.now ?? Date.now)(),
			});
		}),
	),

	save: editPage.input(announcementSchema).mutation(({ ctx, input }) =>
		announcementCall(async () => {
			const { organizationId: _, ...announcement } = input;
			const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			const saved = await saveAnnouncement(ctx.db(), {
				practitionerId: id,
				userId: ctx.user.id,
				nowMs: (ctx.now ?? Date.now)(),
				announcement,
				headers: ctx.headers,
			});
			expireAnnouncementPages(id);
			return saved;
		}),
	),

	delete: editPage
		.input(z.object({ id: z.number().int().positive().max(2_147_483_647) }))
		.mutation(({ ctx, input }) =>
			announcementCall(async () => {
				const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
				await deleteAnnouncement(ctx.db(), {
					practitionerId: id,
					userId: ctx.user.id,
					id: input.id,
					headers: ctx.headers,
				});
				expireAnnouncementPages(id);
				return { ok: true as const };
			}),
		),
});

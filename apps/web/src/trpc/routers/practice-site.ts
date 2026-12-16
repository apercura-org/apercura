import { TRPCError } from "@trpc/server";
import { practiceSiteSchema } from "~/lib/practice-site-schema";
import { practiceSitesEnabled } from "~/server/practice-site/config";
import {
	PracticeSiteError,
	practiceSiteEditorData,
	publishPracticeSite,
	savePracticeSite,
	unpublishPracticeSite,
} from "~/server/practice-site/service";
import { createTRPCRouter, memberProcedure } from "../init";

/** The owner alone: the site is published under their name. With the feature off, nothing here. */
const ownSite = memberProcedure({ organization: ["update"] }).use(({ next }) => {
	if (!practiceSitesEnabled()) throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND" });
	return next();
});

const CODE_FOR: Record<PracticeSiteError["code"], TRPCError["code"]> = {
	NOT_FOUND: "NOT_FOUND",
	SLUG_TAKEN: "CONFLICT",
	LEGAL_REQUIRED: "BAD_REQUEST",
	PAGE_NOT_PUBLISHED: "PRECONDITION_FAILED",
};

async function siteCall<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof PracticeSiteError) {
			throw new TRPCError({ code: CODE_FOR[error.code], message: error.code, cause: error });
		}
		throw error;
	}
}

/**
 * The web site of the page the checked organization owns. Nothing to expire from a cache: the
 * site's own row is read at each visit, and the page it draws from has its tags already.
 */
export const practiceSiteRouter = createTRPCRouter({
	get: ownSite.query(({ ctx }) =>
		siteCall(() => practiceSiteEditorData(ctx.db(), ctx.organizationId)),
	),

	save: ownSite.input(practiceSiteSchema).mutation(({ ctx, input }) =>
		siteCall(() =>
			savePracticeSite(ctx.db(), {
				organizationId: ctx.organizationId,
				userId: ctx.user.id,
				now: new Date((ctx.now ?? Date.now)()),
				site: input,
			}),
		),
	),

	publish: ownSite.mutation(({ ctx }) =>
		siteCall(() =>
			publishPracticeSite(ctx.db(), {
				organizationId: ctx.organizationId,
				now: new Date((ctx.now ?? Date.now)()),
			}),
		),
	),

	unpublish: ownSite.mutation(({ ctx }) =>
		siteCall(async () => {
			await unpublishPracticeSite(ctx.db(), ctx.organizationId);
			return { ok: true as const };
		}),
	),
});

import { TRPCError } from "@trpc/server";
import type { Permissions } from "~/server/auth/access";
import { locumEnabled } from "~/server/locum/config";
import { type Context, memberProcedure, mfaProcedure, platformAdminProcedure } from "./init";

/*
 * What every router of the replacements starts from (FEATURE_LOCUM, docs/locum.md).
 */

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!locumEnabled()) throw new TRPCError({ code: "NOT_FOUND", message: "LOCUM_DISABLED" });
}

/** A person acting for themselves, as a locum. */
export const personProcedure = mfaProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

/** A member acting for a practice, with whatever else of it the action touches. */
export const practiceProcedure = (
	action: NonNullable<Permissions["locum"]>[number],
	also: Omit<Permissions, "locum"> = {},
) =>
	memberProcedure({ locum: [action], ...also }).use(({ next }) => {
		assertEnabled();
		return next();
	});

/** A platform administrator on the licences that let students replace. */
export const licenceReviewProcedure = platformAdminProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

export const nowOf = (ctx: Context) => (ctx.now ?? Date.now)();

export async function limit(
	ctx: Context,
	key: string,
	rule: { max: number; windowSeconds: number },
) {
	if (!(await ctx.rateLimit(key, rule))) throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
}

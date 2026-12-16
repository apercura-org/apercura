import { member, organization, session } from "@apercura/db/schema";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gt, ne } from "drizzle-orm";
import { z } from "zod";
import { AccountError, deleteAccount, deletionPlan } from "~/server/account/service";
import { hasSecondFactor, secondFactors } from "~/server/auth/membership";
import { afterAccountDeletion } from "~/server/gdpr/service";
import { expireSchedulePages } from "~/server/schedule/service";
import { getStorage, storageConfigured } from "~/server/storage";
import { authedProcedure, createTRPCRouter, mfaProcedure } from "../init";

/** The signed-in person's own account: second factors, sessions, memberships. */
export const accountRouter = createTRPCRouter({
	status: authedProcedure.query(async ({ ctx }) => {
		const factors = await secondFactors(ctx.db(), ctx.user.id);
		return {
			email: ctx.user.email,
			name: ctx.user.name,
			totp: factors.totp,
			passkeys: factors.passkeys,
			hasSecondFactor: hasSecondFactor(factors),
			mfaVerified: Boolean(ctx.session.mfaVerifiedAt),
		};
	}),

	/** Open sessions, newest first. Tokens never leave the server. */
	sessions: mfaProcedure.query(async ({ ctx }) => {
		const rows = await ctx
			.db()
			.select({
				id: session.id,
				createdAt: session.createdAt,
				updatedAt: session.updatedAt,
				expiresAt: session.expiresAt,
				userAgent: session.userAgent,
				mfaMethod: session.mfaMethod,
			})
			.from(session)
			.where(and(eq(session.userId, ctx.user.id), gt(session.expiresAt, new Date())))
			.orderBy(desc(session.updatedAt));
		return rows.map((row) => ({ ...row, current: row.id === ctx.session.id }));
	}),

	/** Signs out one other session. The current one signs out with the sign-out button. */
	revokeSession: mfaProcedure
		.input(z.object({ id: z.string().min(1).max(64) }))
		.mutation(async ({ ctx, input }) => {
			if (input.id === ctx.session.id) {
				throw new TRPCError({ code: "BAD_REQUEST" });
			}
			const deleted = await ctx
				.db()
				.delete(session)
				.where(
					and(
						eq(session.id, input.id),
						eq(session.userId, ctx.user.id),
						ne(session.id, ctx.session.id),
					),
				)
				.returning({ id: session.id });
			if (deleted.length === 0) {
				throw new TRPCError({ code: "NOT_FOUND" });
			}
			return { ok: true as const };
		}),

	/** Organizations the person belongs to, with their role, read from the database. */
	memberships: mfaProcedure.query(async ({ ctx }) =>
		ctx
			.db()
			.select({
				organizationId: organization.id,
				name: organization.name,
				role: member.role,
			})
			.from(member)
			.innerJoin(organization, eq(organization.id, member.organizationId))
			.where(eq(member.userId, ctx.user.id))
			.orderBy(asc(organization.name)),
	),

	/** What deleting the account would do to the practices it owns. */
	deletionPlan: mfaProcedure.query(({ ctx }) => deletionPlan(ctx.db(), ctx.user.id)),

	/**
	 * Deletes the account. The caller retypes their email address, and says for
	 * each practice with a team whether it is closed or handed to a member.
	 */
	delete: mfaProcedure
		.input(
			z.object({
				confirmEmail: z.string().trim().toLowerCase(),
				practices: z
					.record(
						z.string().min(1).max(64),
						z.discriminatedUnion("kind", [
							z.object({ kind: z.literal("close") }),
							z.object({ kind: z.literal("transfer"), memberUserId: z.string().min(1).max(64) }),
						]),
					)
					.default({}),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			if (input.confirmEmail !== ctx.user.email.toLowerCase()) {
				throw new TRPCError({ code: "BAD_REQUEST", message: "CONFIRMATION_MISMATCH" });
			}
			try {
				const result = await deleteAccount(ctx.db(), getStorage(), {
					userId: ctx.user.id,
					practices: input.practices,
					headers: ctx.headers,
				});
				for (const id of result.namedOn) expireSchedulePages(id);
				// Never fails the request: the account is already gone.
				await afterAccountDeletion(ctx.db(), {
					userId: ctx.user.id,
					practitionerIds: result.practitionerIds,
					storage: storageConfigured() ? getStorage() : null,
				});
				return { ok: true as const };
			} catch (error) {
				if (error instanceof AccountError) {
					throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.code });
				}
				throw error;
			}
		}),
});

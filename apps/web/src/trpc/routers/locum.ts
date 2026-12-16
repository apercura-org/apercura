import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	applicationMessageSchema,
	cancelReasonSchema,
	LOCUM_FIELDS,
	locumProfileSchema,
	missionSchema,
} from "~/lib/locum-schema";
import type { Permissions } from "~/server/auth/access";
import {
	applyToMission,
	confirmTerms,
	declineApplication,
	missionApplications,
	myApplications,
	withdrawApplication,
} from "~/server/locum/applications";
import { LOCUM_LIMITS, locumEnabled } from "~/server/locum/config";
import {
	acceptApplication,
	cancelEngagement,
	engagement,
	myEngagements,
} from "~/server/locum/engagements";
import { locumTrpc } from "~/server/locum/errors";
import {
	cancelMission,
	createMission,
	missionFormData,
	openMission,
	practiceMission,
	practiceMissions,
	updateMission,
} from "~/server/locum/missions";
import { locumProfile, saveLocumProfile, searchTowns } from "~/server/locum/profile";
import { missionForLocum, searchMissions } from "~/server/locum/search";
import { type Context, createTRPCRouter, memberProcedure, mfaProcedure } from "../init";

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!locumEnabled()) throw new TRPCError({ code: "NOT_FOUND", message: "LOCUM_DISABLED" });
}

/** A person acting for themselves, as a locum. */
const personProcedure = mfaProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

/** A member acting for a practice. */
const practiceProcedure = (action: NonNullable<Permissions["locum"]>[number]) =>
	memberProcedure({ locum: [action] }).use(({ next }) => {
		assertEnabled();
		return next();
	});

const nowOf = (ctx: Context) => (ctx.now ?? Date.now)();

async function limit(ctx: Context, key: string, rule: { max: number; windowSeconds: number }) {
	if (!(await ctx.rateLimit(key, rule))) throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
}

const revision = z.number().int().positive();
const missionId = z.object({ missionId: z.uuid() });
const missionAt = missionId.extend({ revision });
const applicationId = z.object({ applicationId: z.uuid() });
const engagementId = z.object({ engagementId: z.uuid() });
const dateCursor = z.object({ date: z.iso.date(), id: z.uuid() }).nullish();

/**
 * Replacements between practitioners (FEATURE_LOCUM, docs/locum.md). A practice's side goes
 * through the organization the middleware checked; a locum's side through the caller's own
 * profile. No procedure carries patient data.
 */
export const locumRouter = createTRPCRouter({
	profile: createTRPCRouter({
		get: personProcedure.query(({ ctx }) => locumProfile(ctx.db(), ctx.user.id)),

		save: personProcedure
			.input(locumProfileSchema)
			.mutation(({ ctx, input }) =>
				locumTrpc(() => saveLocumProfile(ctx.db(), ctx.user.id, input)),
			),

		/** Towns for the base and the search: public names, no personal data. */
		towns: personProcedure
			.input(z.object({ q: z.string().trim().min(2).max(60) }))
			.query(({ ctx, input }) => searchTowns(ctx.db(), input.q)),
	}),

	/** The missions as a locum finds them. */
	search: createTRPCRouter({
		list: personProcedure
			.input(
				z.object({
					sort: z.enum(["distance", "start"]).default("distance"),
					placeId: z.number().int().positive().nullable().default(null),
					radiusKm: z
						.number()
						.int()
						.min(LOCUM_FIELDS.radiusMin)
						.max(LOCUM_FIELDS.radiusMax)
						.nullable()
						.default(null),
					from: z.iso.date().nullable().default(null),
					to: z.iso.date().nullable().default(null),
					minRetrocession: z.number().min(0).max(100).nullable().default(null),
					minDailyCents: z
						.number()
						.int()
						.min(0)
						.max(LOCUM_FIELDS.dailyMinimum * 100)
						.nullable()
						.default(null),
					cursor: z
						.object({ meters: z.number().int().min(0), date: z.iso.date(), id: z.uuid() })
						.nullish(),
				}),
			)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					searchMissions(
						ctx.db(),
						ctx.user.id,
						{ ...input, cursor: input.cursor ?? null },
						nowOf(ctx),
					),
				),
			),

		get: personProcedure
			.input(missionId)
			.query(({ ctx, input }) =>
				locumTrpc(() => missionForLocum(ctx.db(), ctx.user.id, input.missionId, nowOf(ctx))),
			),
	}),

	/** The practice's own missions. */
	missions: createTRPCRouter({
		form: practiceProcedure("write").query(({ ctx }) =>
			locumTrpc(() => missionFormData(ctx.db(), ctx.organizationId)),
		),

		list: practiceProcedure("read")
			.input(z.object({ cursor: dateCursor }))
			.query(({ ctx, input }) =>
				practiceMissions(ctx.db(), {
					organizationId: ctx.organizationId,
					cursor: input.cursor ?? null,
					nowMs: nowOf(ctx),
				}),
			),

		get: practiceProcedure("read")
			.input(missionId)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					practiceMission(ctx.db(), {
						organizationId: ctx.organizationId,
						missionId: input.missionId,
						nowMs: nowOf(ctx),
					}),
				),
			),

		create: practiceProcedure("write")
			.input(z.object({ data: missionSchema }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					createMission(ctx.db(), {
						organizationId: ctx.organizationId,
						data: input.data,
						nowMs: nowOf(ctx),
					}),
				),
			),

		update: practiceProcedure("write")
			.input(missionAt.extend({ data: missionSchema }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					updateMission(ctx.db(), {
						organizationId: ctx.organizationId,
						missionId: input.missionId,
						revision: input.revision,
						data: input.data,
						nowMs: nowOf(ctx),
					}),
				),
			),

		/** Opens a draft, or reopens a mission whose replacement was cancelled. */
		open: practiceProcedure("write")
			.input(missionAt.extend({ event: z.enum(["publish", "reopen"]) }))
			.mutation(async ({ ctx, input }) => {
				await limit(
					ctx,
					`locum-publish:${ctx.organizationId}`,
					LOCUM_LIMITS.publishedPerOrganization,
				);
				return locumTrpc(() =>
					openMission(ctx.db(), {
						organizationId: ctx.organizationId,
						missionId: input.missionId,
						revision: input.revision,
						event: input.event,
						nowMs: nowOf(ctx),
					}),
				);
			}),

		cancel: practiceProcedure("write")
			.input(missionAt)
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					cancelMission(ctx.db(), {
						organizationId: ctx.organizationId,
						missionId: input.missionId,
						revision: input.revision,
						nowMs: nowOf(ctx),
					}),
				),
			),

		applications: practiceProcedure("read")
			.input(missionId)
			.query(({ ctx, input }) =>
				missionApplications(ctx.db(), {
					organizationId: ctx.organizationId,
					missionId: input.missionId,
				}),
			),
	}),

	applications: createTRPCRouter({
		mine: personProcedure
			.input(
				z.object({
					cursor: z
						.object({
							at: z
								.string()
								.max(40)
								.regex(/^[\d :.+-]+$/),
							id: z.uuid(),
						})
						.nullish(),
				}),
			)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					myApplications(ctx.db(), {
						userId: ctx.user.id,
						cursor: input.cursor ?? null,
						nowMs: nowOf(ctx),
					}),
				),
			),

		send: personProcedure
			.input(missionAt.extend({ message: applicationMessageSchema }))
			.mutation(async ({ ctx, input }) => {
				await limit(ctx, `locum-apply:${ctx.user.id}`, LOCUM_LIMITS.applicationsPerUser);
				return locumTrpc(() =>
					applyToMission(ctx.db(), {
						userId: ctx.user.id,
						missionId: input.missionId,
						revision: input.revision,
						message: input.message,
						nowMs: nowOf(ctx),
					}),
				);
			}),

		withdraw: personProcedure.input(applicationId).mutation(({ ctx, input }) =>
			locumTrpc(() =>
				withdrawApplication(ctx.db(), {
					userId: ctx.user.id,
					applicationId: input.applicationId,
					nowMs: nowOf(ctx),
				}),
			),
		),

		/** Agrees to the terms the practice changed after the application. */
		confirmTerms: personProcedure
			.input(applicationId.extend({ revision }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					confirmTerms(ctx.db(), {
						userId: ctx.user.id,
						applicationId: input.applicationId,
						revision: input.revision,
					}),
				),
			),

		decline: practiceProcedure("write")
			.input(applicationId)
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					declineApplication(ctx.db(), {
						organizationId: ctx.organizationId,
						applicationId: input.applicationId,
						nowMs: nowOf(ctx),
					}),
				),
			),

		accept: practiceProcedure("engage")
			.input(applicationId.extend({ revision }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					acceptApplication(ctx.db(), {
						organizationId: ctx.organizationId,
						applicationId: input.applicationId,
						revision: input.revision,
						nowMs: nowOf(ctx),
					}),
				),
			),
	}),

	engagements: createTRPCRouter({
		mine: personProcedure.input(z.object({ cursor: dateCursor })).query(({ ctx, input }) =>
			locumTrpc(() =>
				myEngagements(ctx.db(), {
					userId: ctx.user.id,
					cursor: input.cursor ?? null,
					nowMs: nowOf(ctx),
				}),
			),
		),

		get: personProcedure.input(engagementId).query(({ ctx, input }) =>
			locumTrpc(() =>
				engagement(ctx.db(), {
					party: { side: "locum", userId: ctx.user.id },
					engagementId: input.engagementId,
					nowMs: nowOf(ctx),
				}),
			),
		),

		cancel: personProcedure
			.input(engagementId.extend({ reason: cancelReasonSchema }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					cancelEngagement(ctx.db(), {
						party: { side: "locum", userId: ctx.user.id },
						engagementId: input.engagementId,
						reason: input.reason,
						nowMs: nowOf(ctx),
					}),
				),
			),

		getForPractice: practiceProcedure("read")
			.input(engagementId)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					engagement(ctx.db(), {
						party: { side: "practice", organizationId: ctx.organizationId },
						engagementId: input.engagementId,
						nowMs: nowOf(ctx),
					}),
				),
			),

		cancelForPractice: practiceProcedure("engage")
			.input(engagementId.extend({ reason: cancelReasonSchema }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					cancelEngagement(ctx.db(), {
						party: { side: "practice", organizationId: ctx.organizationId },
						engagementId: input.engagementId,
						reason: input.reason,
						nowMs: nowOf(ctx),
					}),
				),
			),
	}),
});

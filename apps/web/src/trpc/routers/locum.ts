import { periodLength } from "@apercura/core/locum";
import { z } from "zod";
import {
	applicationMessageSchema,
	availabilityDaySchema,
	availabilityPeriodSchema,
	cancelReasonSchema,
	LOCUM_FIELDS,
	locumProfileSchema,
	missionSchema,
	proposalSchema,
} from "~/lib/locum-schema";
import {
	applyToMission,
	confirmTerms,
	declineApplication,
	missionApplications,
	myApplications,
	withdrawApplication,
} from "~/server/locum/applications";
import {
	availabilityBetween,
	fillAvailability,
	setAvailability,
} from "~/server/locum/availability";
import { missionLocums } from "~/server/locum/candidates";
import { LOCUM_LIMITS } from "~/server/locum/config";
import {
	acceptApplication,
	acceptProposal,
	cancelEngagement,
	engagement,
	myEngagements,
} from "~/server/locum/engagements";
import { locumTrpc } from "~/server/locum/errors";
import {
	favouriteLocums,
	favouritePractices,
	setFavouriteLocum,
	setFavouritePractice,
} from "~/server/locum/favourites";
import { myLicences, withdrawLicence } from "~/server/locum/licences";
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
import {
	declineProposal,
	missionProposals,
	myProposals,
	sendProposals,
} from "~/server/locum/proposals";
import { missionForLocum, missionsForYou, searchMissions } from "~/server/locum/search";
import { expireSchedulePages } from "~/server/schedule/service";
import { createTRPCRouter } from "../init";
import { limit, nowOf, personProcedure, practiceProcedure } from "../locum-procedures";
import { locumContractsRouter } from "./locum-contracts";
import { locumMessagesRouter } from "./locum-messages";
import { locumStatementsRouter } from "./locum-statements";

const revision = z.number().int().positive();
const missionId = z.object({ missionId: z.uuid() });
const missionAt = missionId.extend({ revision });
const applicationId = z.object({ applicationId: z.uuid() });
const engagementId = z.object({ engagementId: z.uuid() });
const proposalId = z.object({ proposalId: z.uuid() });
/** A page of a list sorted by the moment a row was written. */
const momentCursor = z
	.object({
		at: z
			.string()
			.max(40)
			.regex(/^[\d :.+-]+$/),
		id: z.uuid(),
	})
	.nullish();
const dateCursor = z.object({ date: z.iso.date(), id: z.uuid() }).nullish();

/**
 * Replacements between practitioners (FEATURE_LOCUM, docs/locum.md). A practice's side goes
 * through the organization the middleware checked; a locum's side through the caller's own
 * profile. No procedure carries patient data.
 */
export const locumRouter = createTRPCRouter({
	profile: createTRPCRouter({
		get: personProcedure.query(({ ctx }) => locumProfile(ctx.db(), ctx.user.id, nowOf(ctx))),

		save: personProcedure
			.input(locumProfileSchema)
			.mutation(({ ctx, input }) =>
				locumTrpc(() => saveLocumProfile(ctx.db(), ctx.user.id, input, nowOf(ctx))),
			),

		/** Towns for the base and the search: public names, no personal data. */
		towns: personProcedure
			.input(z.object({ q: z.string().trim().min(2).max(60) }))
			.query(({ ctx, input }) => searchTowns(ctx.db(), input.q)),
	}),

	/**
	 * The caller's student licences. Sending one carries a document, so it goes through
	 * `/api/pro/locum/licence`.
	 */
	licence: createTRPCRouter({
		mine: personProcedure.query(({ ctx }) => myLicences(ctx.db(), ctx.user.id, nowOf(ctx))),

		withdraw: personProcedure.mutation(({ ctx }) =>
			locumTrpc(() => withdrawLicence(ctx.db(), ctx.user.id, nowOf(ctx))),
		),
	}),

	/** The days a locum can work. Only theirs, and only they read them. */
	availability: createTRPCRouter({
		between: personProcedure
			.input(
				z
					.object({ from: z.iso.date(), to: z.iso.date() })
					// A month view with the days around it, never a whole history at once.
					.refine(({ from, to }) => from <= to && periodLength(from, to) <= 62),
			)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					availabilityBetween(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				),
			),

		set: personProcedure
			.input(availabilityDaySchema)
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					setAvailability(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				),
			),

		/** The same part on the chosen weekdays of a period. */
		fill: personProcedure
			.input(availabilityPeriodSchema)
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					fillAvailability(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				),
			),
	}),

	/** The missions as a locum finds them. */
	search: createTRPCRouter({
		/** What the job matched with the caller. */
		forYou: personProcedure
			.input(
				z.object({
					cursor: z
						.object({ date: z.iso.date(), meters: z.number().int().min(0), id: z.uuid() })
						.nullish(),
				}),
			)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					missionsForYou(ctx.db(), {
						userId: ctx.user.id,
						cursor: input.cursor ?? null,
						nowMs: nowOf(ctx),
					}),
				),
			),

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
					nowMs: nowOf(ctx),
				}),
			),
	}),

	/** Missions a practice proposed to someone it chose. */
	proposals: createTRPCRouter({
		mine: personProcedure.input(z.object({ cursor: momentCursor })).query(({ ctx, input }) =>
			locumTrpc(() =>
				myProposals(ctx.db(), {
					userId: ctx.user.id,
					cursor: input.cursor ?? null,
					nowMs: nowOf(ctx),
				}),
			),
		),

		/** Commits both sides: the practice agreed by asking. */
		accept: personProcedure
			.input(proposalId.extend({ revision }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					acceptProposal(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				),
			),

		decline: personProcedure
			.input(proposalId)
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					declineProposal(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				),
			),

		/** The locums the practice may propose one of its open missions to. */
		locums: practiceProcedure("read")
			.input(
				missionId.extend({
					cursor: z
						.object({
							days: z.number().int().min(0),
							meters: z.number().int().min(0),
							id: z.uuid(),
						})
						.nullish(),
				}),
			)
			.query(({ ctx, input }) =>
				locumTrpc(() =>
					missionLocums(ctx.db(), {
						organizationId: ctx.organizationId,
						missionId: input.missionId,
						cursor: input.cursor ?? null,
						nowMs: nowOf(ctx),
					}),
				),
			),

		/** The daily limit is counted on the proposals themselves: one call may send several. */
		send: practiceProcedure("engage")
			.input(missionAt.extend(proposalSchema.shape))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					sendProposals(ctx.db(), {
						organizationId: ctx.organizationId,
						missionId: input.missionId,
						revision: input.revision,
						profileIds: input.profileIds,
						delayHours: input.delayHours,
						nowMs: nowOf(ctx),
					}),
				),
			),

		sent: practiceProcedure("read")
			.input(missionId)
			.query(({ ctx, input }) =>
				missionProposals(ctx.db(), {
					organizationId: ctx.organizationId,
					missionId: input.missionId,
					nowMs: nowOf(ctx),
				}),
			),
	}),

	messages: locumMessagesRouter,

	/** Who each side keeps in mind. Never shown to the other. */
	favourites: createTRPCRouter({
		locums: practiceProcedure("read").query(({ ctx }) =>
			favouriteLocums(ctx.db(), ctx.organizationId, nowOf(ctx)),
		),

		setLocum: practiceProcedure("write")
			.input(z.object({ profileId: z.uuid(), keep: z.boolean() }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					setFavouriteLocum(ctx.db(), {
						organizationId: ctx.organizationId,
						profileId: input.profileId,
						keep: input.keep,
					}),
				),
			),

		practices: personProcedure.query(({ ctx }) =>
			locumTrpc(() => favouritePractices(ctx.db(), ctx.user.id, nowOf(ctx))),
		),

		setPractice: personProcedure
			.input(z.object({ practiceId: z.string().min(1).max(64), keep: z.boolean() }))
			.mutation(({ ctx, input }) =>
				locumTrpc(() =>
					setFavouritePractice(ctx.db(), {
						userId: ctx.user.id,
						organizationId: input.practiceId,
						keep: input.keep,
					}),
				),
			),
	}),

	applications: createTRPCRouter({
		mine: personProcedure.input(z.object({ cursor: momentCursor })).query(({ ctx, input }) =>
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
						nowMs: nowOf(ctx),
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
				locumTrpc(async () => {
					const { practitionerIds } = await cancelEngagement(ctx.db(), {
						party: { side: "locum", userId: ctx.user.id },
						engagementId: input.engagementId,
						reason: input.reason,
						nowMs: nowOf(ctx),
					});
					for (const id of practitionerIds) expireSchedulePages(id);
				}),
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
				locumTrpc(async () => {
					const { practitionerIds } = await cancelEngagement(ctx.db(), {
						party: { side: "practice", organizationId: ctx.organizationId },
						engagementId: input.engagementId,
						reason: input.reason,
						nowMs: nowOf(ctx),
					});
					for (const id of practitionerIds) expireSchedulePages(id);
				}),
			),
	}),

	statements: locumStatementsRouter,

	contracts: locumContractsRouter,
});

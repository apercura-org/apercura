import { LOCUM_PROFESSIONS } from "@apercura/core/locum";
import { OPENING_KINDS } from "@apercura/core/openings";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { answerMessageSchema, OPENING_FIELDS, openingSchema } from "~/lib/openings-schema";
import type { Permissions } from "~/server/auth/access";
import { searchTowns } from "~/server/locum/profile";
import {
	answerOpening,
	decideAnswer,
	myAnswers,
	openingAnswers,
	withdrawAnswer,
} from "~/server/openings/answers";
import { OPENING_LIMITS, openingsEnabled } from "~/server/openings/config";
import { openingTrpc } from "~/server/openings/errors";
import {
	createOpening,
	endOpening,
	openingFormData,
	practiceOpening,
	practiceOpenings,
	showOpening,
	updateOpening,
} from "~/server/openings/openings";
import { openingForReader, searchOpenings } from "~/server/openings/search";
import { createTRPCRouter, memberProcedure, mfaProcedure } from "../init";
import { limit, nowOf } from "../locum-procedures";

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!openingsEnabled()) throw new TRPCError({ code: "NOT_FOUND", message: "OPENINGS_DISABLED" });
}

/** A person reading and answering for themselves. */
const readerProcedure = mfaProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

/** A member acting for a practice, with the rights the replacements ask for. */
const practiceProcedure = (action: NonNullable<Permissions["locum"]>[number]) =>
	memberProcedure({ locum: [action] }).use(({ next }) => {
		assertEnabled();
		return next();
	});

const openingId = z.object({ openingId: z.uuid() });
const openingAt = openingId.extend({ revision: z.number().int().positive() });
const answerId = z.object({ answerId: z.uuid() });
/** A moment as PostgreSQL prints it. */
const moment = z
	.string()
	.max(40)
	.regex(/^[\d :.+-]+$/);
const momentCursor = z.object({ at: moment, id: z.uuid() }).nullish();

/**
 * Collaborations, associations and practices to take over (FEATURE_OPENINGS, docs/openings.md).
 * No procedure carries patient data, and what a practice leaves out of its opening (its name, its
 * page, its address) is not in what another practitioner is answered.
 */
export const openingsRouter = createTRPCRouter({
	/** Towns to measure from: public names, no personal data. */
	towns: readerProcedure
		.input(z.object({ q: z.string().trim().min(2).max(60) }))
		.query(({ ctx, input }) => searchTowns(ctx.db(), input.q)),

	list: readerProcedure
		.input(
			z
				.object({
					sort: z.enum(["distance", "date"]).default("date"),
					professionCode: z.enum(LOCUM_PROFESSIONS).nullable().default(null),
					kind: z.enum(OPENING_KINDS).nullable().default(null),
					placeId: z.number().int().positive().nullable().default(null),
					radiusKm: z
						.number()
						.int()
						.min(OPENING_FIELDS.radiusMin)
						.max(OPENING_FIELDS.radiusMax)
						.nullable()
						.default(null),
					availableBy: z.iso.date().nullable().default(null),
					cursor: z.object({ meters: z.number().int().min(0), at: moment, id: z.uuid() }).nullish(),
				})
				// A distance is one from a town.
				.refine(({ sort, placeId }) => sort === "date" || placeId !== null),
		)
		.query(({ ctx, input }) =>
			openingTrpc(() =>
				searchOpenings(
					ctx.db(),
					ctx.user.id,
					{ ...input, cursor: input.cursor ?? null },
					nowOf(ctx),
				),
			),
		),

	get: readerProcedure
		.input(openingId)
		.query(({ ctx, input }) =>
			openingTrpc(() => openingForReader(ctx.db(), ctx.user.id, input.openingId, nowOf(ctx))),
		),

	/** The caller's own answers. */
	answers: createTRPCRouter({
		mine: readerProcedure
			.input(z.object({ cursor: momentCursor }))
			.query(({ ctx, input }) =>
				myAnswers(ctx.db(), { userId: ctx.user.id, cursor: input.cursor ?? null }),
			),

		send: readerProcedure
			.input(openingId.extend({ message: answerMessageSchema }))
			.mutation(async ({ ctx, input }) => {
				await limit(ctx, `openings-answer:${ctx.user.id}`, OPENING_LIMITS.answersPerUser);
				return openingTrpc(() =>
					answerOpening(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				);
			}),

		withdraw: readerProcedure
			.input(answerId)
			.mutation(({ ctx, input }) =>
				openingTrpc(() =>
					withdrawAnswer(ctx.db(), { userId: ctx.user.id, ...input, nowMs: nowOf(ctx) }),
				),
			),
	}),

	/** The practice's own openings and the answers to them. */
	ofPractice: createTRPCRouter({
		form: practiceProcedure("write").query(({ ctx }) =>
			openingTrpc(() => openingFormData(ctx.db(), ctx.organizationId)),
		),

		list: practiceProcedure("read")
			.input(z.object({ cursor: momentCursor }))
			.query(({ ctx, input }) =>
				practiceOpenings(ctx.db(), {
					organizationId: ctx.organizationId,
					cursor: input.cursor ?? null,
					nowMs: nowOf(ctx),
				}),
			),

		get: practiceProcedure("read")
			.input(openingId)
			.query(({ ctx, input }) =>
				openingTrpc(() =>
					practiceOpening(ctx.db(), {
						organizationId: ctx.organizationId,
						openingId: input.openingId,
						nowMs: nowOf(ctx),
					}),
				),
			),

		create: practiceProcedure("write")
			.input(z.object({ data: openingSchema }))
			.mutation(({ ctx, input }) =>
				openingTrpc(() =>
					createOpening(ctx.db(), {
						organizationId: ctx.organizationId,
						data: input.data,
						nowMs: nowOf(ctx),
					}),
				),
			),

		update: practiceProcedure("write")
			.input(openingAt.extend({ data: openingSchema }))
			.mutation(({ ctx, input }) =>
				openingTrpc(() =>
					updateOpening(ctx.db(), {
						organizationId: ctx.organizationId,
						openingId: input.openingId,
						revision: input.revision,
						data: input.data,
						nowMs: nowOf(ctx),
					}),
				),
			),

		/** Puts a draft on show, or says that an opening still stands. */
		show: practiceProcedure("write")
			.input(openingAt.extend({ event: z.enum(["publish", "confirm"]) }))
			.mutation(async ({ ctx, input }) => {
				await limit(
					ctx,
					`openings-publish:${ctx.organizationId}`,
					OPENING_LIMITS.publishedPerOrganization,
				);
				return openingTrpc(() =>
					showOpening(ctx.db(), {
						organizationId: ctx.organizationId,
						openingId: input.openingId,
						revision: input.revision,
						event: input.event,
						nowMs: nowOf(ctx),
					}),
				);
			}),

		end: practiceProcedure("write")
			.input(openingAt.extend({ event: z.enum(["fill", "withdraw"]) }))
			.mutation(({ ctx, input }) =>
				openingTrpc(() =>
					endOpening(ctx.db(), {
						organizationId: ctx.organizationId,
						openingId: input.openingId,
						revision: input.revision,
						event: input.event,
						nowMs: nowOf(ctx),
					}),
				),
			),

		answers: practiceProcedure("read")
			.input(openingId)
			.query(({ ctx, input }) =>
				openingAnswers(ctx.db(), {
					organizationId: ctx.organizationId,
					openingId: input.openingId,
					nowMs: nowOf(ctx),
				}),
			),

		accept: practiceProcedure("engage")
			.input(answerId)
			.mutation(({ ctx, input }) =>
				openingTrpc(() =>
					decideAnswer(ctx.db(), {
						organizationId: ctx.organizationId,
						answerId: input.answerId,
						decision: "accepted",
						nowMs: nowOf(ctx),
					}),
				),
			),

		decline: practiceProcedure("write")
			.input(answerId)
			.mutation(({ ctx, input }) =>
				openingTrpc(() =>
					decideAnswer(ctx.db(), {
						organizationId: ctx.organizationId,
						answerId: input.answerId,
						decision: "declined",
						nowMs: nowOf(ctx),
					}),
				),
			),
	}),
});

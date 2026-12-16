import { z } from "zod";
import { accessMarginSchema, handoverSheetSchema } from "~/lib/locum-handover-schema";
import { locumTrpc } from "~/server/locum/errors";
import { grantAgendaAccess, revokeAgendaAccess } from "~/server/locum/handover/access";
import {
	publishReplacement,
	setNameConsent,
	unpublishReplacement,
} from "~/server/locum/handover/publication";
import { saveHandoverSheet } from "~/server/locum/handover/sheet";
import { handover, handoverSetup, replacedAppointments } from "~/server/locum/handover/view";
import { expireSchedulePages } from "~/server/schedule/service";
import { createTRPCRouter } from "../init";
import { nowOf, personProcedure, practiceProcedure } from "../locum-procedures";

const engagementId = z.object({ engagementId: z.uuid() });

const expirePages = ({ practitionerIds }: { practitionerIds: readonly number[] }) => {
	for (const id of practitionerIds) expireSchedulePages(id);
};

/**
 * What follows a confirmed replacement (docs/locum.md): the name on the practitioner's page, the
 * temporary access to their agenda, the appointments already taken and the practical notes. The
 * locum only agrees to their name and reads; what the locum does with the agenda goes through the
 * agenda's own procedures.
 */
export const locumHandoverRouter = createTRPCRouter({
	get: personProcedure.input(engagementId).query(({ ctx, input }) =>
		locumTrpc(() =>
			handover(ctx.db(), {
				party: { side: "locum", userId: ctx.user.id },
				engagementId: input.engagementId,
				nowMs: nowOf(ctx),
			}),
		),
	),

	setNameConsent: personProcedure
		.input(engagementId.extend({ consent: z.boolean() }))
		.mutation(({ ctx, input }) =>
			locumTrpc(async () => {
				expirePages(
					await setNameConsent(ctx.db(), { ...input, userId: ctx.user.id, nowMs: nowOf(ctx) }),
				);
			}),
		),

	getForPractice: practiceProcedure("read")
		.input(engagementId)
		.query(({ ctx, input }) =>
			locumTrpc(async () => ({
				...(await handover(ctx.db(), {
					party: { side: "practice", organizationId: ctx.organizationId },
					engagementId: input.engagementId,
					nowMs: nowOf(ctx),
				})),
				...(await handoverSetup(ctx.db(), ctx.organizationId)),
			})),
		),

	/** Already taken on the replaced days: nothing is sent, the practice decides in its agenda. */
	appointments: practiceProcedure("read", { agenda: ["read"] })
		.input(engagementId)
		.query(({ ctx, input }) =>
			locumTrpc(() =>
				replacedAppointments(ctx.db(), {
					organizationId: ctx.organizationId,
					engagementId: input.engagementId,
					nowMs: nowOf(ctx),
				}),
			),
		),

	publish: practiceProcedure("engage", { page: ["update"] })
		.input(engagementId)
		.mutation(({ ctx, input }) =>
			locumTrpc(async () => {
				expirePages(
					await publishReplacement(ctx.db(), {
						organizationId: ctx.organizationId,
						engagementId: input.engagementId,
						userId: ctx.user.id,
						nowMs: nowOf(ctx),
					}),
				);
			}),
		),

	unpublish: practiceProcedure("engage", { page: ["update"] })
		.input(engagementId)
		.mutation(({ ctx, input }) =>
			locumTrpc(async () => {
				expirePages(
					await unpublishReplacement(ctx.db(), {
						organizationId: ctx.organizationId,
						engagementId: input.engagementId,
						nowMs: nowOf(ctx),
					}),
				);
			}),
		),

	grantAccess: practiceProcedure("engage")
		.input(engagementId.extend({ marginDays: accessMarginSchema }))
		.mutation(({ ctx, input }) =>
			locumTrpc(() =>
				grantAgendaAccess(ctx.db(), {
					organizationId: ctx.organizationId,
					engagementId: input.engagementId,
					marginDays: input.marginDays,
					userId: ctx.user.id,
					nowMs: nowOf(ctx),
				}),
			),
		),

	revokeAccess: practiceProcedure("engage")
		.input(engagementId)
		.mutation(({ ctx, input }) =>
			locumTrpc(() =>
				revokeAgendaAccess(ctx.db(), {
					organizationId: ctx.organizationId,
					engagementId: input.engagementId,
					userId: ctx.user.id,
				}),
			),
		),

	saveSheet: practiceProcedure("write")
		.input(engagementId.extend({ sheet: handoverSheetSchema }))
		.mutation(({ ctx, input }) =>
			locumTrpc(() =>
				saveHandoverSheet(ctx.db(), {
					organizationId: ctx.organizationId,
					engagementId: input.engagementId,
					sheet: input.sheet,
					nowMs: nowOf(ctx),
				}),
			),
		),
});

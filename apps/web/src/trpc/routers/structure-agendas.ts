import type { Database } from "@apercura/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import { refreshNextFreeFor } from "~/server/booking/next-free";
import { practitionerRefInput } from "~/server/practitioner-ref";
import { practitionerOfOrganization } from "~/server/profile/service";
import { refreshPractitioners } from "~/server/refresh";
import {
	STRUCTURE_AGENDA_LIMITS,
	structureAgendasEnabled,
} from "~/server/structures/agendas/config";
import type { HandOverActor } from "~/server/structures/agendas/hand-over";
import {
	type AgendaParty,
	agendasOfPractitioner,
	agendasOfStructure,
	answerAgenda,
	endAgenda,
	practitionerToHost,
	requestAgenda,
	structureToAsk,
} from "~/server/structures/agendas/service";
import { structureOfOrganization } from "~/server/structures/service";
import { bookingRuntime } from "../booking-runtime";
import { type Context, createTRPCRouter, memberProcedure } from "../init";
import { finess, structureCall } from "./structures";

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!structureAgendasEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "STRUCTURE_AGENDAS_DISABLED" });
	}
}

/** Whose agendas a structure runs is its owner's decision; its team only handles them. */
const ownStructure = memberProcedure({ organization: ["update"] }, { of: "structure" }).use(
	({ next }) => {
		assertEnabled();
		return next();
	},
);

/** A practitioner's own decisions, for the page their practice owns: its owner, nobody else. */
const ownPage = memberProcedure({ organization: ["update"] }).use(({ next }) => {
	assertEnabled();
	return next();
});

const agendaId = z.object({ agendaId: z.uuid() });

const nowOf = (ctx: Context) => (ctx.now ?? Date.now)();

type MemberContext = Context & { user: { id: string }; organizationId: string };

const structureParty = async (db: Database, organizationId: string): Promise<AgendaParty> => ({
	side: "structure",
	organizationId,
	pageId: (await structureOfOrganization(db, organizationId)).id,
});

const practitionerParty = async (db: Database, organizationId: string): Promise<AgendaParty> => ({
	side: "practitioner",
	organizationId,
	pageId: (await practitionerOfOrganization(db, organizationId)).id,
});

const deciderOf = (ctx: MemberContext): HandOverActor => {
	const { requestId, ipHash } = bookingRuntime(ctx);
	return { actor: `user:${ctx.user.id}`, userId: ctx.user.id, requestId, ipHash };
};

async function assertMayAsk(ctx: MemberContext) {
	const limit = STRUCTURE_AGENDA_LIMITS.requests;
	if (!(await ctx.rateLimit(`structure-agenda:${ctx.organizationId}`, limit))) {
		throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
	}
}

/** What patients are offered changed: at the structure, and at the practitioner's own practice. */
async function refreshBoth(ctx: Context, pages: { structureId: number; practitionerId: number }) {
	await refreshNextFreeFor(bookingRuntime(ctx), pages.practitionerId, { force: true });
	await refreshPractitioners(ctx.db().$client, [pages.structureId, pages.practitionerId]);
}

/**
 * Agendas a structure runs for the practitioners who work there (FEATURE_STRUCTURES with
 * FEATURE_BOOKING): who asks, who accepts, who ends it. The agendas themselves are read and
 * handled through `agenda.*`, and set up through `calendar.*`, like any other.
 */
export const structureAgendasRouter = createTRPCRouter({
	ofStructure: ownStructure.query(({ ctx }) =>
		structureCall(async () => {
			const { pageId } = await structureParty(ctx.db(), ctx.organizationId);
			return agendasOfStructure(ctx.db(), {
				organizationId: ctx.organizationId,
				structureId: pageId,
				nowMs: nowOf(ctx),
			});
		}),
	),

	/** The structure offers to run the agenda of a practitioner whose page is claimed. */
	invite: ownStructure.input(z.object({ ref: practitionerRefInput })).mutation(({ ctx, input }) =>
		structureCall(async () => {
			await assertMayAsk(ctx);
			const db = ctx.db();
			return requestAgenda(db, {
				by: "structure",
				structure: await structureParty(db, ctx.organizationId),
				practitioner: await practitionerToHost(db, input.ref),
				nowMs: nowOf(ctx),
			});
		}),
	),

	/** The structure's answer to a practitioner who asked. */
	answerRequest: ownStructure
		.input(agendaId.extend({ accept: z.boolean(), locale: z.enum(LOCALES) }))
		.mutation(({ ctx, input }) =>
			structureCall(async () => {
				const pages = await answerAgenda(ctx.db(), {
					party: await structureParty(ctx.db(), ctx.organizationId),
					agendaId: input.agendaId,
					accept: input.accept,
					// The practitioner said it when they asked.
					handOver: false,
					by: deciderOf(ctx),
					locale: input.locale,
					nowMs: nowOf(ctx),
					headers: ctx.headers,
				});
				if (input.accept) await refreshBoth(ctx, pages);
				return { ok: true as const };
			}),
		),

	/**
	 * Withdraws a request, or ends an agenda: the patients still expected stay with the structure,
	 * or go to the practitioner's own practice.
	 */
	end: ownStructure.input(agendaId.extend({ handOver: z.boolean() })).mutation(({ ctx, input }) =>
		structureCall(async () => {
			const { handedOver, remaining, ...pages } = await endAgenda(ctx.db(), {
				party: await structureParty(ctx.db(), ctx.organizationId),
				agendaId: input.agendaId,
				handOver: input.handOver,
				by: deciderOf(ctx),
				nowMs: nowOf(ctx),
				headers: ctx.headers,
			});
			await refreshBoth(ctx, pages);
			return { handedOver, remaining };
		}),
	),

	ofPractice: ownPage.query(({ ctx }) =>
		structureCall(async () => {
			const { pageId } = await practitionerParty(ctx.db(), ctx.organizationId);
			return agendasOfPractitioner(ctx.db(), {
				organizationId: ctx.organizationId,
				practitionerId: pageId,
				nowMs: nowOf(ctx),
			});
		}),
	),

	/** The practitioner asks a structure to run their agenda there. */
	ask: ownPage.input(finess.extend({ handOver: z.boolean() })).mutation(({ ctx, input }) =>
		structureCall(async () => {
			await assertMayAsk(ctx);
			const db = ctx.db();
			return requestAgenda(db, {
				by: "practitioner",
				structure: await structureToAsk(db, input.finess),
				practitioner: await practitionerParty(db, ctx.organizationId),
				handOver: input.handOver,
				nowMs: nowOf(ctx),
			});
		}),
	),

	/** The practitioner's answer, with what becomes of the appointments they already have there. */
	answer: ownPage
		.input(agendaId.extend({ accept: z.boolean(), handOver: z.boolean(), locale: z.enum(LOCALES) }))
		.mutation(({ ctx, input }) =>
			structureCall(async () => {
				const pages = await answerAgenda(ctx.db(), {
					party: await practitionerParty(ctx.db(), ctx.organizationId),
					agendaId: input.agendaId,
					accept: input.accept,
					handOver: input.handOver,
					by: deciderOf(ctx),
					locale: input.locale,
					nowMs: nowOf(ctx),
					headers: ctx.headers,
				});
				if (input.accept) await refreshBoth(ctx, pages);
				return { ok: true as const };
			}),
		),

	/** The practitioner withdraws a request, or leaves: the structure honours what is booked. */
	leave: ownPage.input(agendaId).mutation(({ ctx, input }) =>
		structureCall(async () => {
			const { remaining, ...pages } = await endAgenda(ctx.db(), {
				party: await practitionerParty(ctx.db(), ctx.organizationId),
				agendaId: input.agendaId,
				handOver: false,
				by: deciderOf(ctx),
				nowMs: nowOf(ctx),
				headers: ctx.headers,
			});
			await refreshBoth(ctx, pages);
			return { remaining };
		}),
	),
});

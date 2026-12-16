import type { Database } from "@apercura/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { parseFinessRef } from "~/lib/finess-ref";
import { structureInputSchema } from "~/lib/structure-schema";
import { notifyStructureInvitation } from "~/server/claims/notify";
import { practitionerRefInput } from "~/server/practitioner-ref";
import { practitionerOfOrganization } from "~/server/profile/service";
import { refreshPractitioners } from "~/server/refresh";
import { STRUCTURE_LIMITS, structuresEnabled } from "~/server/structures/config";
import {
	answerStructure,
	inviteProfessional,
	removeProfessional,
	StructureError,
	structureProfessionalsOf,
	structuresOfPractitioner,
} from "~/server/structures/links";
import {
	closeStructure,
	saveStructure,
	startStructureClaim,
	structureEditorData,
	structureOfOrganization,
	structurePreview,
	transferStructure,
} from "~/server/structures/service";
import { type Context, createTRPCRouter, memberProcedure, mfaProcedure } from "../init";
import { CLAIM_LIMIT } from "./claims";
import { service } from "./errors";

const CODE_FOR: Record<StructureError["code"], TRPCError["code"]> = {
	NOT_FOUND: "NOT_FOUND",
	NOT_CLAIMED: "PRECONDITION_FAILED",
	ALREADY_INVITED: "CONFLICT",
	ALREADY_LINKED: "CONFLICT",
	DECLINED: "PRECONDITION_FAILED",
	TOO_MANY: "BAD_REQUEST",
	NO_SUCH_MEMBER: "BAD_REQUEST",
	NO_PLACE: "PRECONDITION_FAILED",
};

export async function structureCall<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await service(run);
	} catch (error) {
		if (error instanceof StructureError) {
			throw new TRPCError({ code: CODE_FOR[error.code], message: error.code, cause: error });
		}
		if (error instanceof Error && error.name === "ProfileError") {
			throw new TRPCError({ code: "NOT_FOUND", message: "NOT_FOUND", cause: error });
		}
		throw error;
	}
}

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!structuresEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "STRUCTURES_DISABLED" });
	}
}

const nowOf = (ctx: Context) => (ctx.now ?? Date.now)();

/** Someone who may become the person in charge: no structure yet. */
const personProcedure = mfaProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

/** A structure's team: its owner and those they invited edit the page. */
const readPage = memberProcedure({ page: ["read"] }, { of: "structure" });
const editPage = memberProcedure({ page: ["update"] }, { of: "structure" });
/** Who works there, and who the structure belongs to: its owner's decisions. */
const ownStructure = memberProcedure({ organization: ["update"] }, { of: "structure" });
const endStructure = memberProcedure({ organization: ["delete"] }, { of: "structure" });

/** A practitioner's own answers, for the page their practice owns: its owner, nobody else. */
const ownPage = memberProcedure({ organization: ["update"] }).use(({ next }) => {
	assertEnabled();
	return next();
});

export const finess = z.object({
	finess: z
		.string()
		.max(300)
		.transform((value, context) => {
			const parsed = parseFinessRef(value);
			if (parsed) return parsed;
			context.addIssue({ code: "custom", message: "finess" });
			return z.NEVER;
		}),
});
const linkId = z.object({ linkId: z.number().int().positive() });

const structureId = async (db: Database, organizationId: string) =>
	(await structureOfOrganization(db, organizationId)).id;

/**
 * Pages managed by their structure (FEATURE_STRUCTURES): its claim, its page and its
 * professionals. Its team and its opening hours use `team` and `schedule`, like a practice's.
 */
export const structuresRouter = createTRPCRouter({
	/** The establishment a FINESS number designates, before its claim starts. */
	preview: personProcedure
		.input(finess)
		.query(({ ctx, input }) => structureCall(() => structurePreview(ctx.db(), input.finess))),

	/** Then the claim goes on like any other (`claims.*`). Same daily limit. */
	startClaim: personProcedure.input(finess).mutation(async ({ ctx, input }) => {
		if (!(await ctx.rateLimit(`claim:${ctx.user.id}`, CLAIM_LIMIT))) {
			throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
		}
		return structureCall(() => startStructureClaim(ctx.db(), ctx.user.id, input.finess));
	}),

	get: readPage.query(({ ctx }) =>
		structureCall(async () =>
			structureEditorData(ctx.db(), await structureId(ctx.db(), ctx.organizationId)),
		),
	),

	save: editPage.input(z.object({ content: structureInputSchema })).mutation(({ ctx, input }) =>
		structureCall(async () => {
			const id = await structureId(ctx.db(), ctx.organizationId);
			await saveStructure(ctx.db(), id, input.content);
			await refreshPractitioners(ctx.db().$client, [id]);
			return structureEditorData(ctx.db(), id);
		}),
	),

	professionals: ownStructure.query(({ ctx }) =>
		structureCall(async () =>
			structureProfessionalsOf(ctx.db(), await structureId(ctx.db(), ctx.organizationId)),
		),
	),

	invite: ownStructure.input(z.object({ ref: practitionerRefInput })).mutation(({ ctx, input }) =>
		structureCall(async () => {
			const limit = STRUCTURE_LIMITS.invitationsPerStructure;
			if (!(await ctx.rateLimit(`structure-invite:${ctx.organizationId}`, limit))) {
				throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
			}
			const db = ctx.db();
			const invited = await inviteProfessional(db, {
				structureId: await structureId(db, ctx.organizationId),
				ref: input.ref,
				nowMs: nowOf(ctx),
			});
			const send = () => notifyStructureInvitation(db, invited);
			if (ctx.defer) ctx.defer(send);
			else await send();
			return { id: invited.id };
		}),
	),

	/** Withdraws an invitation, or stops showing a professional. */
	removeProfessional: ownStructure.input(linkId).mutation(({ ctx, input }) =>
		structureCall(async () => {
			const db = ctx.db();
			const id = await structureId(db, ctx.organizationId);
			const { practitionerId } = await removeProfessional(db, {
				structureId: id,
				linkId: input.linkId,
			});
			await refreshPractitioners(db.$client, [id, practitionerId]);
			return { ok: true as const };
		}),
	),

	transfer: endStructure
		.input(z.object({ memberUserId: z.string().min(1).max(64) }))
		.mutation(({ ctx, input }) =>
			structureCall(async () => {
				await transferStructure(ctx.db(), {
					structureId: await structureId(ctx.db(), ctx.organizationId),
					organizationId: ctx.organizationId,
					userId: ctx.user.id,
					toUserId: input.memberUserId,
					headers: ctx.headers,
				});
				return { ok: true as const };
			}),
		),

	/** The structure leaves: its page goes back to the register's facts. */
	close: endStructure.mutation(({ ctx }) =>
		structureCall(async () => {
			const id = await structureId(ctx.db(), ctx.organizationId);
			const { returned } = await closeStructure(ctx.db(), {
				structureId: id,
				organizationId: ctx.organizationId,
				userId: ctx.user.id,
				nowMs: nowOf(ctx),
				headers: ctx.headers,
			});
			await refreshPractitioners(ctx.db().$client, [id, ...returned]);
			return { ok: true as const };
		}),
	),

	/** The structures that invited the practitioner of a practice, or show them. */
	ofPractice: ownPage.query(({ ctx }) =>
		structureCall(async () => {
			const { id } = await practitionerOfOrganization(ctx.db(), ctx.organizationId);
			return structuresOfPractitioner(ctx.db(), id);
		}),
	),

	/** The practitioner accepts, declines, or leaves later. */
	answer: ownPage.input(linkId.extend({ accept: z.boolean() })).mutation(({ ctx, input }) =>
		structureCall(async () => {
			const db = ctx.db();
			const { id } = await practitionerOfOrganization(db, ctx.organizationId);
			const { structureId: structure } = await answerStructure(db, {
				practitionerId: id,
				linkId: input.linkId,
				accept: input.accept,
				nowMs: nowOf(ctx),
			});
			await refreshPractitioners(db.$client, [id, structure]);
			return { ok: true as const };
		}),
	),
});

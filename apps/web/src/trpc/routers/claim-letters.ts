import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	claimLettersEnabled,
	LETTER_CODE_LIMIT,
	LETTER_REQUEST_LIMIT,
} from "~/server/claims/letters/config";
import { tellLetters } from "~/server/claims/letters/notices";
import { letterQueue, markLettersSent, stopLetter } from "~/server/claims/letters/queue";
import {
	giveUpLetter,
	letterForClaimant,
	redeemLetter,
	requestLetter,
} from "~/server/claims/letters/service";
import { afterApproval } from "~/server/claims/notify";
import { createTRPCRouter, mfaProcedure, platformAdminProcedure } from "../init";
import { limit, nowOf } from "../locum-procedures";
import { alertClaimQueue } from "./claims";
import { service } from "./errors";

/** After the access checks, so a switched-off feature answers the same to everyone allowed. */
function assertEnabled() {
	if (!claimLettersEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "CLAIM_BY_POST_DISABLED" });
	}
}

const claimantProcedure = mfaProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

const administratorProcedure = platformAdminProcedure.use(({ next }) => {
	assertEnabled();
	return next();
});

const claimId = z.object({ claimId: z.uuid() });

/**
 * Claims proved by a code sent by post (FEATURE_CLAIM_BY_POST, docs/claim-by-post.md). The
 * claimant never gives an address: the letter goes to the one the register holds.
 */
export const claimLettersRouter = createTRPCRouter({
	get: claimantProcedure
		.input(claimId)
		.query(({ ctx, input }) =>
			service(() => letterForClaimant(ctx.db(), input.claimId, ctx.user.id, nowOf(ctx))),
		),

	request: claimantProcedure.input(claimId).mutation(async ({ ctx, input }) => {
		await limit(ctx, `claim-letter:${ctx.user.id}`, LETTER_REQUEST_LIMIT);
		await service(() =>
			requestLetter(ctx.db(), {
				claimId: input.claimId,
				userId: ctx.user.id,
				nowMs: nowOf(ctx),
			}),
		);
		alertClaimQueue(ctx, ctx.db(), "letters");
		return { ok: true as const };
	}),

	giveUp: claimantProcedure.input(claimId).mutation(async ({ ctx, input }) => {
		await service(() =>
			giveUpLetter(ctx.db(), {
				claimId: input.claimId,
				userId: ctx.user.id,
				nowMs: nowOf(ctx),
			}),
		);
		return { ok: true as const };
	}),

	/** The code of the letter. Whatever was typed counts as an attempt when it is not the right one. */
	redeem: claimantProcedure
		.input(claimId.extend({ code: z.string().min(1).max(40) }))
		.mutation(async ({ ctx, input }) => {
			await limit(ctx, `claim-letter-code:${ctx.user.id}`, LETTER_CODE_LIMIT);
			const approval = await service(() =>
				redeemLetter(ctx.db(), { ...input, userId: ctx.user.id, nowMs: nowOf(ctx) }),
			);
			if (approval) await afterApproval(ctx.db(), approval);
			// Not verified by the code alone: a contest, or a structure's claim, for the administrators.
			else alertClaimQueue(ctx, ctx.db());
			return { verified: approval !== null };
		}),

	/** The letters to print and post, by day, and those under way. Never a code. */
	queue: administratorProcedure.query(({ ctx }) => letterQueue(ctx.db(), ctx.user.id)),

	markSent: administratorProcedure
		.input(z.object({ ids: z.array(z.uuid()).min(1).max(500) }))
		.mutation(async ({ ctx, input }) => {
			const sent = await markLettersSent(ctx.db(), {
				ids: input.ids,
				adminId: ctx.user.id,
				nowMs: nowOf(ctx),
				headers: ctx.headers,
			});
			await tellLetters(ctx.db(), sent, "claimLetterSent");
			return { sent: sent.length };
		}),

	/** The post brought it back, or it will not be sent. */
	stop: administratorProcedure
		.input(z.object({ id: z.uuid(), outcome: z.enum(["returned", "cancelled"]) }))
		.mutation(async ({ ctx, input }) => {
			const letter = await service(() =>
				stopLetter(ctx.db(), {
					...input,
					adminId: ctx.user.id,
					nowMs: nowOf(ctx),
					headers: ctx.headers,
				}),
			);
			await tellLetters(
				ctx.db(),
				[letter],
				input.outcome === "returned" ? "claimLetterReturned" : "claimLetterCancelled",
			);
			return { ok: true as const };
		}),
});

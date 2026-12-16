import type { Database } from "@apercura/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { CONTRACT_FIELDS } from "~/lib/locum-contract-fields";
import {
	changeRequestSchema,
	contractDetailsSchema,
	contractDraftSchema,
} from "~/lib/locum-contract-schema";
import { plainText } from "~/lib/profile-schema";
import type { Permissions } from "~/server/auth/access";
import { contractsEnabled } from "~/server/locum/config";
import { engagementContracts } from "~/server/locum/contract-view";
import {
	type ContractParty,
	completeContract,
	declarePaperSignature,
	keepContracts,
	markContractsRead,
	markSentToCouncil,
	proposeContract,
	reopenContract,
	saveContract,
	signContract,
	voidContract,
} from "~/server/locum/contracts";
import { locumTrpc } from "~/server/locum/errors";
import { type Context, createTRPCRouter } from "../init";
import { nowOf, personProcedure, practiceProcedure } from "../locum-procedures";

/** Contracts have a flag of their own, checked after the one of the replacements. */
function assertEnabled() {
	if (!contractsEnabled()) {
		throw new TRPCError({ code: "NOT_FOUND", message: "LOCUM_CONTRACTS_DISABLED" });
	}
}

/** A locum, on their own engagements. */
const asLocum = personProcedure.use(({ ctx, next }) => {
	assertEnabled();
	const party: ContractParty = { side: "locum", userId: ctx.user.id };
	return next({ ctx: { party } });
});

/** A member, on the engagements of their practice. */
const asPractice = (action: NonNullable<Permissions["locum"]>[number]) =>
	practiceProcedure(action).use(({ ctx, next }) => {
		assertEnabled();
		const party: ContractParty = {
			side: "practice",
			organizationId: ctx.organizationId,
			userId: ctx.user.id,
		};
		return next({ ctx: { party } });
	});

const engagementId = z.object({ engagementId: z.uuid() });
const contractId = z.object({ contractId: z.uuid() });
const contractAt = contractId.extend({ version: z.number().int().positive() });
/** When a draft was read, in epoch milliseconds: a change made since is refused. */
const seenAt = z.number().int().positive();
const inputs = {
	engagementId,
	/** The latest change among the contracts on screen; 0 without any. */
	read: engagementId.extend({ seenAt: z.number().int().nonnegative() }),
	save: engagementId.extend({
		draft: contractId.extend({ seenAt }).nullable(),
		data: contractDraftSchema,
	}),
	propose: contractId.extend({ seenAt }),
	complete: contractAt.extend({ details: contractDetailsSchema }),
	/** The locum says what to change; the practice edits the draft itself. */
	requestChange: contractAt.extend({ request: changeRequestSchema }),
	reopen: contractAt.transform((input) => ({ ...input, request: null })),
	contractId,
	contractAt,
	sign: contractId.extend({
		/** The document the person read. */
		documentSha256: z.string().regex(/^[0-9a-f]{64}$/),
		name: plainText(CONTRACT_FIELDS.signerName),
		/** "I have read this document and I accept to sign it." */
		consent: z.literal(true),
	}),
	sent: contractId.extend({ sentOn: z.iso.date().nullable() }),
	keep: engagementId.extend({ keep: z.boolean() }),
};

/** What the procedure adds to the client's input: who acts, for which side, and the time it is. */
interface Established {
	party: ContractParty;
	nowMs: number;
	mfaVerifiedAt: Date;
}

/** Runs a service with the validated input, for the side the procedure established. */
function call<Input extends Pick<Established, "party">, Result>(
	service: (db: Database, input: Input) => Promise<Result>,
) {
	return (opts: {
		ctx: Context & Pick<Established, "party" | "mfaVerifiedAt">;
		input: Omit<Input, keyof Established>;
	}) => {
		const { ctx, input } = opts;
		const established: Established = {
			party: ctx.party,
			nowMs: nowOf(ctx),
			mfaVerifiedAt: ctx.mfaVerifiedAt,
		};
		return locumTrpc(() => service(ctx.db(), { ...input, ...established } as unknown as Input));
	};
}

/**
 * The contracts of an engagement (FEATURE_LOCUM_CONTRACTS, docs/locum.md): `mine` for the locum,
 * `practice` for a member of the practice. An assistant prepares a draft; an owner or a
 * practitioner proposes it; only the practitioner named in it signs. The PDF itself is read at
 * `/api/pro/locum/contracts/{id}`.
 */
export const locumContractsRouter = createTRPCRouter({
	mine: createTRPCRouter({
		ofEngagement: asLocum.input(inputs.engagementId).query(call(engagementContracts)),
		read: asLocum.input(inputs.read).mutation(call(markContractsRead)),
		complete: asLocum.input(inputs.complete).mutation(call(completeContract)),
		requestChange: asLocum.input(inputs.requestChange).mutation(call(reopenContract)),
		sign: asLocum.input(inputs.sign).mutation(call(signContract)),
		signedOnPaper: asLocum.input(inputs.contractAt).mutation(call(declarePaperSignature)),
		sentToCouncil: asLocum.input(inputs.sent).mutation(call(markSentToCouncil)),
		keep: asLocum.input(inputs.keep).mutation(call(keepContracts)),
	}),
	practice: createTRPCRouter({
		ofEngagement: asPractice("read").input(inputs.engagementId).query(call(engagementContracts)),
		read: asPractice("read").input(inputs.read).mutation(call(markContractsRead)),
		save: asPractice("write").input(inputs.save).mutation(call(saveContract)),
		propose: asPractice("engage").input(inputs.propose).mutation(call(proposeContract)),
		reopen: asPractice("engage").input(inputs.reopen).mutation(call(reopenContract)),
		abandon: asPractice("engage").input(inputs.contractId).mutation(call(voidContract)),
		sign: asPractice("engage").input(inputs.sign).mutation(call(signContract)),
		signedOnPaper: asPractice("engage")
			.input(inputs.contractAt)
			.mutation(call(declarePaperSignature)),
		sentToCouncil: asPractice("engage").input(inputs.sent).mutation(call(markSentToCouncil)),
		keep: asPractice("engage").input(inputs.keep).mutation(call(keepContracts)),
	}),
});

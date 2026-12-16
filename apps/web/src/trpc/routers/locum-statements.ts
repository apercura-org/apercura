import { LOCUM_PARTIES } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import { z } from "zod";
import {
	billingDetailsSchema,
	contestReasonSchema,
	feeNoteSchema,
	statementDataSchema,
	workedDaysSchema,
} from "~/lib/locum-statement-schema";
import type { Permissions } from "~/server/auth/access";
import { locumTrpc } from "~/server/locum/errors";
import {
	billingDetails,
	feeNoteForm,
	issueCreditNote,
	issueFeeNote,
	saveBillingDetails,
} from "~/server/locum/statement-billing";
import { statementYear } from "~/server/locum/statement-year";
import {
	acceptStatement,
	contestStatement,
	correctStatement,
	createStatement,
	discardStatement,
	engagementStatements,
	markStatementRead,
	reviseStatement,
	type StatementParty,
	saveStatement,
	sendStatement,
	setCollector,
	statement,
} from "~/server/locum/statements";
import { confirmWorkedDays, proposeWorkedDays } from "~/server/locum/worked-days";
import { type Context, createTRPCRouter } from "../init";
import { personProcedure, practiceProcedure } from "../locum-procedures";

/** A locum, on their own engagements. */
const asLocum = personProcedure.use(({ ctx, next }) =>
	next({ ctx: { party: { side: "locum", userId: ctx.user.id } satisfies StatementParty } }),
);

/** A member, on the engagements of their practice. */
const asPractice = (action: NonNullable<Permissions["locum"]>[number]) =>
	practiceProcedure(action).use(({ ctx, next }) =>
		next({
			ctx: {
				party: { side: "practice", organizationId: ctx.organizationId } satisfies StatementParty,
			},
		}),
	);

const engagementId = z.object({ engagementId: z.uuid() });
const statementId = z.object({ statementId: z.uuid() });
const statementAt = statementId.extend({ revision: z.number().int().positive() });
const inputs = {
	engagementId,
	statementId,
	statementAt,
	year: z.object({ year: z.number().int().min(2000).max(2100).nullable().default(null) }),
	collector: engagementId.extend({ collectedBy: z.enum(LOCUM_PARTIES) }),
	create: engagementId.extend({
		month: z
			.string()
			.regex(/^\d{4}-\d{2}$/)
			.nullable(),
	}),
	save: statementAt.extend({ data: statementDataSchema }),
	contest: statementAt.extend({ reason: contestReasonSchema }),
	billing: z.object({ data: billingDetailsSchema }),
	feeNote: statementId.extend({ data: feeNoteSchema }),
	proposeDays: engagementId.extend({ days: workedDaysSchema }),
	confirmDays: engagementId.extend({ listId: z.uuid() }),
};

/** What the procedure adds to the client's input: the side it established, the time it is. */
interface Established {
	party: StatementParty;
	nowMs: number;
}

/** Settles the caller's own alerts about a statement: an account is told, not a side. */
const read = ({
	ctx,
	input,
}: {
	ctx: Context & { party: StatementParty; user: { id: string } };
	input: { statementId: string; revision: number };
}) =>
	locumTrpc(() => markStatementRead(ctx.db(), { ...input, party: ctx.party, userId: ctx.user.id }));

/** Runs a service with the validated input, for the side the procedure established. */
function call<Input extends Pick<Established, "party">, Result>(
	service: (db: Database, input: Input) => Promise<Result>,
) {
	return (opts: {
		ctx: Context & { party: StatementParty };
		input: Omit<Input, keyof Established>;
	}) => {
		const { ctx, input } = opts;
		const established: Established = { party: ctx.party, nowMs: (ctx.now ?? Date.now)() };
		return locumTrpc(() => service(ctx.db(), { ...input, ...established } as unknown as Input));
	};
}

/**
 * The statements of an engagement and their fee notes (docs/locum.md): the same procedures for
 * either side, `mine` for the locum and `practice` for a member of the practice. An assistant
 * prepares a statement; the owner and the practitioners send and answer it, issue the notes and
 * the credit notes, and agree on the days worked before a cancellation.
 */
export const locumStatementsRouter = createTRPCRouter({
	mine: createTRPCRouter({
		ofEngagement: asLocum.input(inputs.engagementId).query(call(engagementStatements)),
		get: asLocum.input(inputs.statementId).query(call(statement)),
		read: asLocum.input(inputs.statementAt).mutation(read),
		year: asLocum.input(inputs.year).query(call(statementYear)),
		setCollector: asLocum.input(inputs.collector).mutation(call(setCollector)),
		create: asLocum.input(inputs.create).mutation(call(createStatement)),
		correct: asLocum.input(inputs.statementId).mutation(call(correctStatement)),
		save: asLocum.input(inputs.save).mutation(call(saveStatement)),
		discard: asLocum.input(inputs.statementAt).mutation(call(discardStatement)),
		send: asLocum.input(inputs.statementAt).mutation(call(sendStatement)),
		revise: asLocum.input(inputs.statementAt).mutation(call(reviseStatement)),
		accept: asLocum.input(inputs.statementAt).mutation(call(acceptStatement)),
		contest: asLocum.input(inputs.contest).mutation(call(contestStatement)),
		billing: asLocum.query(({ ctx }) => locumTrpc(() => billingDetails(ctx.db(), ctx.party))),
		saveBilling: asLocum
			.input(inputs.billing)
			.mutation(({ ctx, input }) =>
				locumTrpc(() => saveBillingDetails(ctx.db(), ctx.party, input.data)),
			),
		feeNoteForm: asLocum.input(inputs.statementId).query(call(feeNoteForm)),
		issueFeeNote: asLocum.input(inputs.feeNote).mutation(call(issueFeeNote)),
		issueCreditNote: asLocum.input(inputs.statementId).mutation(call(issueCreditNote)),
		proposeWorkedDays: asLocum.input(inputs.proposeDays).mutation(call(proposeWorkedDays)),
		confirmWorkedDays: asLocum.input(inputs.confirmDays).mutation(call(confirmWorkedDays)),
	}),
	practice: createTRPCRouter({
		ofEngagement: asPractice("read").input(inputs.engagementId).query(call(engagementStatements)),
		get: asPractice("read").input(inputs.statementId).query(call(statement)),
		read: asPractice("read").input(inputs.statementAt).mutation(read),
		year: asPractice("read").input(inputs.year).query(call(statementYear)),
		setCollector: asPractice("engage").input(inputs.collector).mutation(call(setCollector)),
		create: asPractice("write").input(inputs.create).mutation(call(createStatement)),
		correct: asPractice("write").input(inputs.statementId).mutation(call(correctStatement)),
		save: asPractice("write").input(inputs.save).mutation(call(saveStatement)),
		discard: asPractice("write").input(inputs.statementAt).mutation(call(discardStatement)),
		send: asPractice("engage").input(inputs.statementAt).mutation(call(sendStatement)),
		revise: asPractice("engage").input(inputs.statementAt).mutation(call(reviseStatement)),
		accept: asPractice("engage").input(inputs.statementAt).mutation(call(acceptStatement)),
		contest: asPractice("engage").input(inputs.contest).mutation(call(contestStatement)),
		billing: asPractice("engage").query(({ ctx }) =>
			locumTrpc(() => billingDetails(ctx.db(), ctx.party)),
		),
		saveBilling: asPractice("engage")
			.input(inputs.billing)
			.mutation(({ ctx, input }) =>
				locumTrpc(() => saveBillingDetails(ctx.db(), ctx.party, input.data)),
			),
		feeNoteForm: asPractice("engage").input(inputs.statementId).query(call(feeNoteForm)),
		issueFeeNote: asPractice("engage").input(inputs.feeNote).mutation(call(issueFeeNote)),
		issueCreditNote: asPractice("engage").input(inputs.statementId).mutation(call(issueCreditNote)),
		proposeWorkedDays: asPractice("engage")
			.input(inputs.proposeDays)
			.mutation(call(proposeWorkedDays)),
		confirmWorkedDays: asPractice("engage")
			.input(inputs.confirmDays)
			.mutation(call(confirmWorkedDays)),
	}),
});

import "server-only";
import { type LocumParty, otherParty } from "@apercura/core/locum";
import { locumEngagements, locumFeeNotes, locumStatements } from "@apercura/db/schema";
import { and, asc, eq, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Executor } from "~/server/db-executor";

/*
 * The fee notes and the credit notes already issued. Their amounts are never stored twice: a note
 * is for what its statement says is due, which no longer changes, and a credit note for the whole
 * of the note it cancels.
 */

/** Condition on `locum.statements`: the period of one statement, its corrections included. */
export const samePeriod = (statement: { engagementId: string; month: string | null }) =>
	and(
		eq(locumStatements.engagementId, statement.engagementId),
		statement.month === null
			? isNull(locumStatements.month)
			: eq(locumStatements.month, statement.month),
	);

/** The documents of the statements `where` names, in the order of their series. */
export async function issuedDocuments(db: Executor, where: SQL | undefined) {
	// What a credit note cancels, or what a note replaces at once (without a credit note between).
	const about = alias(locumFeeNotes, "about");
	const aboutStatement = alias(locumStatements, "about_statement");
	const rows = await db
		.select({
			id: locumFeeNotes.id,
			number: locumFeeNotes.number,
			issuedOn: locumFeeNotes.issuedOn,
			creditsId: locumFeeNotes.creditsId,
			billingDetailsId: locumFeeNotes.billingDetailsId,
			issuerName: locumFeeNotes.issuerName,
			clientName: locumFeeNotes.clientName,
			statementId: locumStatements.id,
			engagementId: locumStatements.engagementId,
			month: locumStatements.month,
			startsOn: locumStatements.startsOn,
			endsOn: locumStatements.endsOn,
			dueCents: locumStatements.dueCents,
			dueFrom: locumStatements.dueFrom,
			aboutNumber: about.number,
			aboutCents: aboutStatement.dueCents,
			cancelled: sql<boolean>`exists (
				select 1 from locum.fee_notes x
				where x.credits_id = ${locumFeeNotes.id} or x.replaces_id = ${locumFeeNotes.id}
			)`,
		})
		.from(locumFeeNotes)
		.innerJoin(locumStatements, eq(locumStatements.id, locumFeeNotes.statementId))
		.innerJoin(locumEngagements, eq(locumEngagements.id, locumStatements.engagementId))
		.leftJoin(
			about,
			eq(about.id, sql`coalesce(${locumFeeNotes.creditsId}, ${locumFeeNotes.replacesId})`),
		)
		.leftJoin(aboutStatement, eq(aboutStatement.id, about.statementId))
		.where(where)
		.orderBy(asc(locumFeeNotes.issuedOn), asc(locumFeeNotes.number), asc(locumFeeNotes.id));
	return rows.map(({ creditsId, dueCents, dueFrom, aboutCents, ...row }) => {
		const kind = creditsId === null ? ("note" as const) : ("credit" as const);
		const cents = dueCents ?? 0;
		return {
			...row,
			kind,
			/** The side that issued it: the one the statement says is owed. */
			side: otherParty(dueFrom as LocumParty),
			/** The amount printed, always positive. */
			cents,
			/** What it changes to the sum billed: less what it cancels. */
			netCents: kind === "credit" ? -cents : cents - (aboutCents ?? 0),
		};
	});
}
export type IssuedDocument = Awaited<ReturnType<typeof issuedDocuments>>[number];

/** The notes of a side that nothing has cancelled yet. */
export const standingNotes = (documents: readonly IssuedDocument[], side: LocumParty) =>
	documents.filter(
		(document) => document.kind === "note" && !document.cancelled && document.side === side,
	);

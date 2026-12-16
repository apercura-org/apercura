import "server-only";
import { billingStep, type LocumParty, otherParty, owedTo } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import {
	locumBillingDetails,
	locumEngagements,
	locumFeeNotes,
	locumStatements,
} from "@apercura/db/schema";
import { and, eq, inArray, isNotNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
	type BilledParty,
	type BillingData,
	type FeeNoteData,
	VAT_GROUNDS,
} from "~/lib/locum-statement-schema";
import type { Executor, Transaction } from "~/server/db-executor";
import { todayIn } from "./clock";
import { correctionsEnabled } from "./config";
import { LocumError } from "./errors";
import {
	type IssuedDocument,
	issuedDocuments,
	samePeriod,
	standingNotes,
} from "./issued-documents";
import { tellOfStatement } from "./notices";
import {
	lockStatement,
	noteOf,
	type StatementParty,
	type StatementRow,
	statement,
} from "./statements";

/*
 * The fee note: issued by the side that is owed money, on an accepted statement, from the billing
 * details it typed once. Numbers follow each other without a gap: the counter is a column of the
 * issuer's row, incremented in the transaction that writes the note, under that row's lock. A
 * credit note takes its number from the same counter. Neither is ever changed or deleted: once a
 * correction says something else, a credit note cancels the former note, and a new one may follow.
 */

/** Whose billing details a side uses: a practice, or the profile of a student, who has none. */
type Issuer = { organizationId: string } | { profileId: string };

/**
 * The issuer a side's fee notes are from. A locum's is the practice that holds their own page:
 * someone who replaces and is replaced issues one single series, as one business.
 */
async function issuerOf(db: Executor, party: StatementParty): Promise<Issuer | null> {
	if (party.side === "practice") return { organizationId: party.organizationId };
	const [row] = await db.execute<{
		profile_id: string;
		via: string;
		organization_id: string | null;
	}>(sql`
		select f.id as profile_id, f.via, m.organization_id from locum.profiles f
		left join directory.practitioners p on p.id = f.practitioner_id
		left join directory.member m on m.organization_id = p.owner_org_id and m.user_id = f.user_id
			and 'owner' = any (regexp_split_to_array(m.role, '\\s*,\\s*'))
		where f.user_id = ${party.userId}
	`);
	if (row?.via === "student_licence") return { profileId: row.profile_id };
	return row?.organization_id ? { organizationId: row.organization_id } : null;
}

const issuedBy = (issuer: Issuer) =>
	"profileId" in issuer
		? eq(locumBillingDetails.profileId, issuer.profileId)
		: eq(locumBillingDetails.organizationId, issuer.organizationId);

async function detailsOf(db: Executor, issuer: Issuer | null) {
	if (!issuer) return null;
	const [row] = await db
		.select({
			name: locumBillingDetails.name,
			soleTrader: locumBillingDetails.soleTrader,
			addressLine: locumBillingDetails.addressLine,
			postcode: locumBillingDetails.postcode,
			town: locumBillingDetails.town,
			siren: locumBillingDetails.siren,
		})
		.from(locumBillingDetails)
		.where(issuedBy(issuer));
	return row ?? null;
}

/** The details a side's fee notes are issued from, or null before they are typed. */
export async function billingDetails(db: Database, party: StatementParty) {
	return detailsOf(db, await issuerOf(db, party));
}

/** Saves them for the next notes: those already issued keep what they printed. */
export async function saveBillingDetails(db: Database, party: StatementParty, data: BillingData) {
	const issuer = await issuerOf(db, party);
	if (!issuer) throw new LocumError("NOT_ELIGIBLE");
	await db
		.insert(locumBillingDetails)
		.values({ ...issuer, ...data })
		.onConflictDoUpdate({
			target:
				"profileId" in issuer ? locumBillingDetails.profileId : locumBillingDetails.organizationId,
			set: { ...data, updatedAt: new Date() },
		});
}

/** The side a statement says is owed money, or null: nobody, or not agreed yet. */
function creditorOf(row: Pick<StatementRow, "status" | "dueFrom">): LocumParty | null {
	return row.status === "accepted" && row.dueFrom ? otherParty(row.dueFrom as LocumParty) : null;
}

/**
 * What the form of a fee note starts from: the issuer's details, and the client as the other side
 * wrote their own, or as the engagement names them. The issuer checks and completes it.
 */
export async function feeNoteForm(
	db: Database,
	input: { party: StatementParty; statementId: string; nowMs: number },
) {
	const { party } = input;
	const { engagement, feeNote } = await statement(db, input);
	if (feeNote.step !== "note") {
		throw new LocumError(feeNote.step === "credit" ? "CREDIT_NOTE_FIRST" : "NOTHING_DUE");
	}
	const [parties] = await db
		.select({
			organizationId: locumEngagements.organizationId,
			profileId: locumEngagements.profileId,
		})
		.from(locumEngagements)
		.where(eq(locumEngagements.id, engagement.id));
	const other = await detailsOf(
		db,
		party.side === "locum"
			? parties?.organizationId
				? { organizationId: parties.organizationId }
				: null
			: await locumIssuer(db, parties?.profileId ?? null),
	);
	const client: BilledParty = other
		? {
				name: other.name,
				addressLine: other.addressLine,
				postcode: other.postcode,
				town: other.town,
			}
		: party.side === "locum"
			? {
					name: engagement.replacedName,
					addressLine: engagement.addressLine ?? "",
					postcode: engagement.postcode ?? "",
					town: engagement.town ?? "",
				}
			: { name: engagement.locumName, addressLine: "", postcode: "", town: "" };
	return { issuer: await billingDetails(db, party), client };
}

async function locumIssuer(db: Executor, profileId: string | null): Promise<Issuer | null> {
	if (!profileId) return null;
	const [row] = await db.execute<{ user_id: string }>(
		sql`select user_id from locum.profiles where id = ${profileId}::uuid`,
	);
	return row ? issuerOf(db, { side: "locum", userId: row.user_id }) : null;
}

/**
 * Issues the fee note of an accepted statement, once: asked again, the note already there is the
 * answer. The issuer's former note on the same period is first cancelled by a credit note; without
 * FEATURE_LOCUM_CORRECTIONS, the new note names the one it cancels and replaces.
 */
export async function issueFeeNote(
	db: Database,
	input: { party: StatementParty; statementId: string; data: FeeNoteData; nowMs: number },
): Promise<{ number: number }> {
	const { party, data } = input;
	return db.transaction(async (tx) => {
		const { engagement, statement: settled } = await lockStatement(tx, party, input.statementId);
		if (creditorOf(settled) !== party.side) throw new LocumError("NOTHING_DUE");
		const [issued] = await tx
			.select({ number: locumFeeNotes.number })
			.from(locumFeeNotes)
			.where(noteOf(settled.id));
		if (issued) return issued;
		const standing = standingNotes(await issuedDocuments(tx, samePeriod(settled)), party.side);
		if (correctionsEnabled() && standing.length > 0) {
			const step = nextStep(settled, party.side, standing);
			throw new LocumError(step === "credit" ? "CREDIT_NOTE_FIRST" : "NOTHING_DUE");
		}
		if (data.vat !== VAT_GROUNDS[party.side]) throw new LocumError("TRANSITION_REFUSED");
		const from = await issuerOf(tx, party);
		if (!from) throw new LocumError("NOT_ELIGIBLE");
		const issuer = await nextNumber(tx, issuedBy(from));
		const replaced = standing.findLast((item) => item.billingDetailsId === issuer.id);
		await tx.insert(locumFeeNotes).values({
			statementId: settled.id,
			billingDetailsId: issuer.id,
			number: issuer.lastNumber,
			replacesId: replaced?.id ?? null,
			issuedOn: todayIn(engagement.timeZone, input.nowMs),
			...issuerColumns(issuer),
			clientName: data.client.name,
			clientAddressLine: data.client.addressLine,
			clientPostcode: data.client.postcode,
			clientTown: data.client.town,
			vat: data.vat,
			dueOn: data.dueOn,
		});
		await tellOfStatement(tx, engagement, party.side, {
			kind: "locum_fee_note_issued",
			statementId: settled.id,
			revision: settled.revision,
		});
		return { number: issuer.lastNumber };
	});
}

/**
 * Takes the next number of an issuer's series, under the lock of its row until the transaction
 * ends: a document that is not written in the end gives its number back.
 */
async function nextNumber(tx: Transaction, series: SQL) {
	const [issuer] = await tx
		.update(locumBillingDetails)
		.set({ lastNumber: sql`${locumBillingDetails.lastNumber} + 1` })
		.where(series)
		.returning();
	if (!issuer) throw new LocumError("BILLING_REQUIRED");
	return issuer;
}

const issuerColumns = (issuer: typeof locumBillingDetails.$inferSelect) => ({
	issuerName: issuer.name,
	issuerSoleTrader: issuer.soleTrader,
	issuerAddressLine: issuer.addressLine,
	issuerPostcode: issuer.postcode,
	issuerTown: issuer.town,
	issuerSiren: issuer.siren,
});

const nextStep = (
	settled: Pick<StatementRow, "dueCents" | "dueFrom">,
	side: LocumParty,
	standing: readonly IssuedDocument[],
) =>
	billingStep(
		owedTo(side, settled),
		standing.map(({ cents }) => cents),
	);

/**
 * Cancels the whole of an issued fee note, once a correction both sides accepted says something
 * else is due: a credit note that names it, the next number of the same series. `statementId` is
 * the statement of that note. Asked again, the credit note already there is the answer.
 */
export async function issueCreditNote(
	db: Database,
	input: { party: StatementParty; statementId: string; nowMs: number },
): Promise<{ number: number }> {
	const { party } = input;
	if (!correctionsEnabled()) throw new LocumError("NOT_FOUND");
	return db.transaction(async (tx) => {
		const { engagement, statement: billed } = await lockStatement(tx, party, input.statementId);
		const documents = await issuedDocuments(tx, samePeriod(billed));
		const credited = documents.find(
			(item) => item.kind === "credit" && item.statementId === billed.id,
		);
		if (credited && credited.side === party.side) return { number: credited.number };
		const standing = standingNotes(documents, party.side);
		const target = standing.find((item) => item.statementId === billed.id);
		const [current] = await tx
			.select()
			.from(locumStatements)
			.where(and(samePeriod(billed), eq(locumStatements.status, "accepted")));
		if (!target || !current || nextStep(current, party.side, standing) !== "credit") {
			throw new LocumError("NOTHING_TO_CREDIT");
		}
		// The note's own series, even if the person has started another since: a student who now has
		// a page. Those details may be gone, with the practice they belonged to.
		const from = target.billingDetailsId
			? eq(locumBillingDetails.id, target.billingDetailsId)
			: await issuerOf(tx, party).then((own) => own && issuedBy(own));
		if (!from) throw new LocumError("NOT_ELIGIBLE");
		const issuer = await nextNumber(tx, from);
		const [note] = await tx.select().from(locumFeeNotes).where(eq(locumFeeNotes.id, target.id));
		if (!note) throw new Error("Fee note not found");
		await tx.insert(locumFeeNotes).values({
			statementId: billed.id,
			creditsId: note.id,
			billingDetailsId: issuer.id,
			number: issuer.lastNumber,
			issuedOn: todayIn(engagement.timeZone, input.nowMs),
			...issuerColumns(issuer),
			clientName: note.clientName,
			clientAddressLine: note.clientAddressLine,
			clientPostcode: note.clientPostcode,
			clientTown: note.clientTown,
			vat: note.vat,
		});
		await tellOfStatement(tx, engagement, party.side, {
			kind: "locum_credit_note_issued",
			statementId: current.id,
			revision: current.revision,
		});
		return { number: issuer.lastNumber };
	});
}

/** A fee note as issued, with the statement it settles: either side may read it. */
export async function feeNote(
	db: Database,
	input: { party: StatementParty; statementId: string; nowMs: number },
) {
	const settled = await statement(db, input);
	const previous = alias(locumFeeNotes, "previous");
	const [row] = await db
		.select({
			note: locumFeeNotes,
			replaces: { number: previous.number, issuedOn: previous.issuedOn },
		})
		.from(locumFeeNotes)
		.leftJoin(previous, eq(previous.id, locumFeeNotes.replacesId))
		.where(noteOf(settled.id));
	if (!row) throw new LocumError("NOT_FOUND");
	return { statement: settled, ...row };
}
export type FeeNote = Awaited<ReturnType<typeof feeNote>>;

/** The credit note that cancels the fee note of a statement: either side may read it. */
export async function creditNote(
	db: Database,
	input: { party: StatementParty; statementId: string; nowMs: number },
) {
	const settled = await statement(db, input);
	const credited = alias(locumFeeNotes, "credited");
	const [row] = await db
		.select({
			note: locumFeeNotes,
			credits: { number: credited.number, issuedOn: credited.issuedOn },
		})
		.from(locumFeeNotes)
		.innerJoin(credited, eq(credited.id, locumFeeNotes.creditsId))
		.where(and(eq(locumFeeNotes.statementId, settled.id), isNotNull(locumFeeNotes.creditsId)));
	// What made it necessary: the correction both sides accepted in place of this statement.
	const [correction] = await db
		.select({ acceptedAt: locumStatements.acceptedAt })
		.from(locumStatements)
		.where(
			and(
				eq(locumStatements.correctsId, settled.id),
				inArray(locumStatements.status, ["accepted", "superseded"]),
			),
		);
	if (!row) throw new LocumError("NOT_FOUND");
	return { statement: settled, correctedAt: correction?.acceptedAt ?? null, ...row };
}
export type CreditNote = Awaited<ReturnType<typeof creditNote>>;

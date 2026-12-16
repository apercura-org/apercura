import "server-only";
import { type LocumParty, otherParty } from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import {
	locumBillingDetails,
	locumEngagements,
	locumFeeNotes,
	locumStatements,
} from "@apercura/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
	type BilledParty,
	type BillingData,
	type FeeNoteData,
	VAT_GROUNDS,
} from "~/lib/locum-statement-schema";
import type { Executor } from "~/server/db-executor";
import { todayIn } from "./clock";
import { LocumError } from "./errors";
import { tellOfStatement } from "./notices";
import { lockStatement, type StatementParty, type StatementRow, statement } from "./statements";

/*
 * The fee note: issued by the side that is owed money, on an accepted statement, from the billing
 * details it typed once. Numbers follow each other without a gap: the counter is a column of the
 * issuer's row, incremented in the transaction that writes the note, under that row's lock.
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
	const { engagement, feeNote, status } = await statement(db, input);
	if (status !== "accepted" || !feeNote.mine || feeNote.issued) throw new LocumError("NOTHING_DUE");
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
 * answer. After a correction, it names the issuer's note on the same days that it cancels.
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
			.where(eq(locumFeeNotes.statementId, settled.id));
		if (issued) return issued;
		if (data.vat !== VAT_GROUNDS[party.side]) throw new LocumError("TRANSITION_REFUSED");
		const from = await issuerOf(tx, party);
		if (!from) throw new LocumError("NOT_ELIGIBLE");
		const [issuer] = await tx
			.update(locumBillingDetails)
			.set({ lastNumber: sql`${locumBillingDetails.lastNumber} + 1` })
			.where(issuedBy(from))
			.returning();
		if (!issuer) throw new LocumError("BILLING_REQUIRED");
		const [replaced] = await tx
			.select({ id: locumFeeNotes.id })
			.from(locumFeeNotes)
			.innerJoin(locumStatements, eq(locumStatements.id, locumFeeNotes.statementId))
			.where(
				and(
					eq(locumStatements.engagementId, engagement.id),
					eq(locumStatements.status, "superseded"),
					eq(locumStatements.startsOn, settled.startsOn),
					eq(locumStatements.endsOn, settled.endsOn),
					eq(locumFeeNotes.billingDetailsId, issuer.id),
				),
			)
			.orderBy(desc(locumFeeNotes.number))
			.limit(1);
		await tx.insert(locumFeeNotes).values({
			statementId: settled.id,
			billingDetailsId: issuer.id,
			number: issuer.lastNumber,
			replacesId: replaced?.id ?? null,
			issuedOn: todayIn(engagement.timeZone, input.nowMs),
			issuerName: issuer.name,
			issuerSoleTrader: issuer.soleTrader,
			issuerAddressLine: issuer.addressLine,
			issuerPostcode: issuer.postcode,
			issuerTown: issuer.town,
			issuerSiren: issuer.siren,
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
		.where(eq(locumFeeNotes.statementId, settled.id));
	if (!row) throw new LocumError("NOT_FOUND");
	return { statement: settled, ...row };
}
export type FeeNote = Awaited<ReturnType<typeof feeNote>>;

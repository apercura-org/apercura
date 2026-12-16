import "server-only";
import {
	DAS2_THRESHOLD_CENTS,
	type LocumParty,
	otherParty,
	type StatementStatus,
} from "@apercura/core/locum";
import type { Database } from "@apercura/db";
import {
	locumEngagements,
	locumFeeNotes,
	locumStatementDays,
	locumStatements,
} from "@apercura/db/schema";
import { and, asc, between, eq, inArray, ne, or, sql } from "drizzle-orm";
import { todayIn } from "./clock";
import { correctionsEnabled } from "./config";
import { issuedDocuments, standingNotes } from "./issued-documents";
import { ofParty, type StatementParty } from "./statements";

/*
 * A year of accepted statements: one row each, then one total per person paid or who paid. It
 * counts statements by the day they were accepted (a correction, by the day of the first one),
 * which a tax declaration does not do: those count payments. Help, never a declaration. The
 * notes and credit notes of the year are listed apart, by the day they were issued.
 */

/** Replacements are in France, its overseas places included: the year starts with Paris's. */
const YEAR_TIME_ZONE = "Europe/Paris";

const sumOf = (column: "fees_cents" | "travel_cents") =>
	sql<number>`(
	select coalesce(sum(d.${sql.raw(column)}), 0)::int8 from ${locumStatementDays} d
	where d.statement_id = ${locumStatements.id}
)`.mapWith(Number);

/** The accepted statements a side counts in `year`, in the order they were accepted. */
export async function acceptedStatements(db: Database, party: StatementParty, year: number) {
	const mine = await ofParty(db, party);
	const documents = await issuedDocuments(db, mine);
	const rows = await db
		.select({
			id: locumStatements.id,
			engagementId: locumStatements.engagementId,
			month: locumStatements.month,
			startsOn: locumStatements.startsOn,
			endsOn: locumStatements.endsOn,
			countedOn: locumStatements.countedOn,
			collectedBy: locumStatements.collectedBy,
			dueCents: locumStatements.dueCents,
			dueFrom: locumStatements.dueFrom,
			feesCents: sumOf("fees_cents"),
			travelCents: sumOf("travel_cents"),
			locumName: locumEngagements.locumName,
			replacedName: locumEngagements.replacedName,
			profileId: locumEngagements.profileId,
			organizationId: locumEngagements.organizationId,
		})
		.from(locumStatements)
		.innerJoin(locumEngagements, eq(locumEngagements.id, locumStatements.engagementId))
		.where(
			and(
				mine,
				eq(locumStatements.status, "accepted"),
				between(locumStatements.countedOn, `${year}-01-01`, `${year}-12-31`),
			),
		)
		.orderBy(
			asc(locumStatements.countedOn),
			asc(locumStatements.startsOn),
			asc(locumStatements.id),
		);
	return rows.map(({ profileId, organizationId, engagementId, month, ...row }) => {
		const collectedBy = row.collectedBy as LocumParty;
		const due = row.dueCents ?? 0;
		// The note that says this amount: the statement's own, or a former one a correction left.
		const note = row.dueFrom
			? standingNotes(documents, otherParty(row.dueFrom as LocumParty)).findLast(
					(item) =>
						item.engagementId === engagementId && item.month === month && item.cents === due,
				)
			: undefined;
		// What the side that collected hands over, or receives on top when it is negative.
		const handedOver = row.dueFrom === collectedBy ? due : -due;
		const kept = row.feesCents + row.travelCents - handedOver;
		return {
			...row,
			countedOn: row.countedOn ?? row.endsOn,
			collectedBy,
			dueCents: due,
			dueFrom: row.dueFrom as LocumParty | null,
			noteNumber: note?.number ?? null,
			locumCents: collectedBy === "locum" ? kept : handedOver,
			practiceCents: collectedBy === "practice" ? kept : handedOver,
			/** Who the other side is, whatever name a statement copied. */
			otherKey:
				party.side === "practice"
					? (profileId ?? row.locumName)
					: (organizationId ?? row.replacedName),
			otherName: party.side === "practice" ? row.locumName : row.replacedName,
		};
	});
}
export type AcceptedStatement = Awaited<ReturnType<typeof acceptedStatements>>[number];

/** The fee notes and the credit notes of a side's replacements issued in `year`, by either side. */
export async function documentsOfYear(db: Database, party: StatementParty, year: number) {
	return issuedDocuments(
		db,
		and(
			await ofParty(db, party),
			between(locumFeeNotes.issuedOn, `${year}-01-01`, `${year}-12-31`),
		),
	);
}

/** What one person was paid, or paid, over the year. */
interface YearTotal {
	key: string;
	name: string;
	cents: number;
	statements: number;
	aboveThreshold: boolean;
}

function totalsBy(rows: readonly AcceptedStatement[]): YearTotal[] {
	const totals = new Map<string, YearTotal>();
	for (const row of rows) {
		const total = totals.get(row.otherKey) ?? {
			key: row.otherKey,
			name: row.otherName,
			cents: 0,
			statements: 0,
			aboveThreshold: false,
		};
		total.cents += row.dueCents;
		total.statements += 1;
		total.aboveThreshold = total.cents > DAS2_THRESHOLD_CENTS;
		totals.set(row.otherKey, total);
	}
	return [...totals.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

/** The yearly page of one side: what waits for it, the year's statements and their totals. */
export async function statementYear(
	db: Database,
	input: { party: StatementParty; year: number | null; nowMs: number },
) {
	const { party } = input;
	const mine = await ofParty(db, party);
	const thisYear = Number(todayIn(YEAR_TIME_ZONE, input.nowMs).slice(0, 4));
	const year = input.year ?? thisYear;
	const counted = await db
		.selectDistinct({
			year: sql<number>`extract(year from ${locumStatements.countedOn})::int`,
		})
		.from(locumStatements)
		.innerJoin(locumEngagements, eq(locumEngagements.id, locumStatements.engagementId))
		.where(and(mine, eq(locumStatements.status, "accepted")));
	const waiting = await db
		.select({
			id: locumStatements.id,
			startsOn: locumStatements.startsOn,
			endsOn: locumStatements.endsOn,
			status: locumStatements.status,
			locumName: locumEngagements.locumName,
			replacedName: locumEngagements.replacedName,
		})
		.from(locumStatements)
		.innerJoin(locumEngagements, eq(locumEngagements.id, locumStatements.engagementId))
		.where(
			and(
				mine,
				or(
					and(eq(locumStatements.status, "sent"), ne(locumStatements.collectedBy, party.side)),
					and(
						inArray(locumStatements.status, ["draft", "contested"]),
						eq(locumStatements.collectedBy, party.side),
					),
				),
			),
		)
		.orderBy(asc(locumStatements.startsOn), asc(locumStatements.id));
	const statements = await acceptedStatements(db, party, year);
	// A credit note may be issued the year after the statements it comes from were accepted.
	const documents = correctionsEnabled() ? await documentsOfYear(db, party, year) : [];
	const issuedYears = correctionsEnabled()
		? await db
				.selectDistinct({ year: sql<number>`extract(year from ${locumFeeNotes.issuedOn})::int` })
				.from(locumFeeNotes)
				.innerJoin(locumStatements, eq(locumStatements.id, locumFeeNotes.statementId))
				.innerJoin(locumEngagements, eq(locumEngagements.id, locumStatements.engagementId))
				.where(mine)
		: [];
	const billed = (own: boolean) =>
		documents
			.filter((item) => (item.side === party.side) === own)
			.reduce((sum, item) => sum + item.netCents, 0);
	return {
		year,
		years: [
			...new Set([thisYear, year, ...[...counted, ...issuedYears].map((row) => row.year)]),
		].sort((a, b) => b - a),
		/** Notes and credit notes issued in the year, and what they add up to for each issuer. */
		billing: {
			documents: documents.map((item) => ({
				id: item.id,
				statementId: item.statementId,
				kind: item.kind,
				number: item.number,
				issuedOn: item.issuedOn,
				mine: item.side === party.side,
				issuerName: item.issuerName,
				aboutNumber: item.aboutNumber,
				cents: item.kind === "credit" ? -item.cents : item.cents,
			})),
			mineCents: billed(true),
			theirsCents: billed(false),
		},
		/** To answer, to finish or to rework: what this side has to do next. */
		waiting: waiting.map(({ locumName, replacedName, status, ...row }) => ({
			...row,
			status: status as StatementStatus,
			otherName: party.side === "practice" ? locumName : replacedName,
		})),
		statements,
		totals: {
			feesCents: statements.reduce((sum, row) => sum + row.feesCents, 0),
			travelCents: statements.reduce((sum, row) => sum + row.travelCents, 0),
			ownCents: statements.reduce(
				(sum, row) => sum + (party.side === "locum" ? row.locumCents : row.practiceCents),
				0,
			),
		},
		paid: totalsBy(statements.filter((row) => row.dueFrom === party.side)),
		received: totalsBy(statements.filter((row) => row.dueFrom && row.dueFrom !== party.side)),
	};
}
export type StatementYear = Awaited<ReturnType<typeof statementYear>>;

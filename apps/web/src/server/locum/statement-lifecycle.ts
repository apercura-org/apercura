import "server-only";
import { type SQL, sql } from "drizzle-orm";
import type { Executor, Transaction } from "~/server/db-executor";
import { dropStatementNotices } from "./notices";

/*
 * What happens to statements when a side leaves, and in the data export. Time needs nothing here:
 * statements and fee notes are deleted with their engagement (`runLocumJob`).
 */

/**
 * A side leaves: the statements nobody can answer any more are erased with its billing details.
 * The accepted ones stay, for the accounts of the side that remains, with their fee notes and the
 * names and addresses those printed. `engagements` is a condition on `locum.engagements e`, and
 * `billedOrganizations` a list or a subquery of organization ids.
 */
export async function endStatements(
	tx: Transaction,
	scope: { engagements: SQL; billedOrganizations: SQL },
) {
	// The engagement first, as every change to a statement does.
	await tx.execute(sql`
		select 1 from locum.engagements e where ${scope.engagements} order by e.id for update
	`);
	const erased = await tx.execute<{ id: string }>(sql`
		delete from locum.statements s using locum.engagements e
		where e.id = s.engagement_id and s.status in ('draft', 'sent', 'contested')
			and ${scope.engagements}
		returning s.id
	`);
	await dropStatementNotices(
		tx,
		[...erased].map((row) => row.id),
	);
	// A list of worked days nobody can confirm any more; an agreed one stays with the statements.
	await tx.execute(sql`
		delete from locum.worked_day_lists l using locum.engagements e
		where e.id = l.engagement_id and l.agreed_at is null and ${scope.engagements}
	`);
	await tx.execute(
		sql`delete from locum.billing_details where organization_id in ${scope.billedOrganizations}`,
	);
}

/**
 * The statements of the person's engagements on both sides, as they may read them (never the
 * other side's drafts), with the fee notes and the billing details of the practices they own.
 */
export async function exportStatements(
	db: Executor,
	input: { userId: string; ownedOrganizationIds: readonly string[] },
) {
	const owned = sql`any (array[${sql.join(
		input.ownedOrganizationIds.map((id) => sql`${id}`),
		sql`, `,
	)}]::text[])`;
	const statements = await db.execute<Record<string, unknown>>(sql`
		select s.id, s.engagement_id as "engagementId", x.side, s.corrects_id as "correctsId",
			s.starts_on as "startsOn", s.ends_on as "endsOn", s.collected_by as "collectedBy",
			s.locum_share_bps as "locumShareBps", s.travel_share_bps as "travelShareBps",
			s.daily_minimum_cents as "dailyMinimumCents", s.note, s.status,
			s.contest_reason as "contestReason", s.due_cents as "dueCents", s.due_from as "dueFrom",
			s.sent_at as "sentAt", s.accepted_at as "acceptedAt", s.created_at as "createdAt",
			(select json_agg(json_build_object('date', d.date, 'feesCents', d.fees_cents,
				'travelCents', d.travel_cents, 'part', d.part) order by d.date)
				from locum.statement_days d where d.statement_id = s.id) as days,
			(select json_build_object('number', n.number, 'issuedOn', n.issued_on,
				'issuerName', n.issuer_name, 'issuerSoleTrader', n.issuer_sole_trader,
				'issuerAddressLine', n.issuer_address_line, 'issuerPostcode', n.issuer_postcode,
				'issuerTown', n.issuer_town, 'issuerSiren', n.issuer_siren,
				'clientName', n.client_name, 'clientAddressLine', n.client_address_line,
				'clientPostcode', n.client_postcode, 'clientTown', n.client_town, 'vat', n.vat,
				'dueOn', n.due_on)
				from locum.fee_notes n where n.statement_id = s.id and n.credits_id is null)
				as "feeNote",
			(select json_build_object('number', c.number, 'issuedOn', c.issued_on,
				'cancelsNumber', n.number, 'issuerName', c.issuer_name,
				'issuerSoleTrader', c.issuer_sole_trader,
				'issuerAddressLine', c.issuer_address_line, 'issuerPostcode', c.issuer_postcode,
				'issuerTown', c.issuer_town, 'issuerSiren', c.issuer_siren,
				'clientName', c.client_name, 'clientAddressLine', c.client_address_line,
				'clientPostcode', c.client_postcode, 'clientTown', c.client_town, 'vat', c.vat)
				from locum.fee_notes c join locum.fee_notes n on n.id = c.credits_id
				where c.statement_id = s.id) as "creditNote"
		from locum.statements s
		join (
			select e.id, 'locum' as side from locum.engagements e
				join locum.profiles f on f.id = e.profile_id where f.user_id = ${input.userId}
			union all
			select e.id, 'practice' from locum.engagements e where e.organization_id = ${owned}
		) x on x.id = s.engagement_id
		where s.status <> 'draft' or s.collected_by = x.side
		order by s.starts_on, s.created_at, s.id
	`);
	const billingDetails = await db.execute<Record<string, unknown>>(sql`
		select b.organization_id as "organizationId", b.name, b.sole_trader as "soleTrader",
			b.address_line as "addressLine", b.postcode, b.town, b.siren,
			b.last_number as "lastNumber", b.created_at as "createdAt", b.updated_at as "updatedAt"
		from locum.billing_details b
		where b.organization_id = ${owned}
			or b.profile_id = (select f.id from locum.profiles f where f.user_id = ${input.userId})
		order by b.created_at
	`);
	return { statements: [...statements], billingDetails: [...billingDetails] };
}

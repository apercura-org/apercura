import "server-only";
import { type ContractContent, isStudent } from "@apercura/core/locum/contract";
import type { Database } from "@apercura/db";
import { locumContracts, locumEngagements } from "@apercura/db/schema";
import { eq, type SQL, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { contractsEnabled } from "./config";
import { contractReference, tellOfContract } from "./notices";

/*
 * What happens to contracts when a side leaves and with time, and their data export. They are
 * deleted with their engagement (`runLocumJob`), their files by the trigger that queues them.
 */

/**
 * True for an engagement `e` a side asked to keep past the retention, from its contract page. The
 * row stays, and so does all that goes with it: its days, contracts, statements and fee notes.
 */
export const contractKept = sql`exists (
	select 1 from locum.contracts k
	where k.engagement_id = e.id and (k.practice_keeps or k.locum_keeps)
)`;

/**
 * A side leaves: the contracts nobody can sign any more are erased. A concluded one stays for the
 * other side, with the names and numbers printed in it, until the retention: only that side may
 * still keep it longer. `engagements` is a condition on `locum.engagements e`.
 */
export async function endContracts(tx: Transaction, engagements: SQL, side: "practice" | "locum") {
	// The engagement first, as every change to a contract does.
	await tx.execute(sql`
		select 1 from locum.engagements e where ${engagements} order by e.id for update
	`);
	await tx.execute(sql`
		delete from locum.contracts c using locum.engagements e
		where e.id = c.engagement_id and ${engagements}
			and c.status not in ('signed', 'signed_on_paper')
	`);
	await tx.execute(sql`
		update locum.contracts c
		set ${sql.raw(`${side}_keeps`)} = false, updated_at = now()
		from locum.engagements e
		where e.id = c.engagement_id and ${engagements} and c.${sql.raw(`${side}_keeps`)}
	`);
}

/**
 * The two reminders to send a concluded contract to the councils, for each side that has not said
 * it did: three days after the signature (two days before the first day if that is sooner), then
 * three weeks after it, a week before the legal limit. A student has no council to send it to.
 * Returns how many contracts were due.
 */
export async function remindCouncils(db: Database, nowMs: number): Promise<number> {
	if (!contractsEnabled()) return 0;
	return db.transaction(async (tx) => {
		const now = at(nowMs);
		const round = sql`case
			when ${now} >= c.concluded_at + interval '21 days' then 2
			when ${now} >= least(c.concluded_at + interval '3 days',
				(e.starts_on - 2)::timestamp at time zone e.time_zone) then 1
			else 0 end`;
		const due = await tx.execute<{ id: string; engagement_id: string; round: number }>(sql`
			select c.id, c.engagement_id, ${round} as round
			from locum.contracts c join locum.engagements e on e.id = c.engagement_id
			where c.concluded_at is not null and c.council_reminders < ${round}
				and e.status <> 'cancelled' and (c.practice_sent_on is null
					or (c.locum_sent_on is null and not c.content->'locum' ? 'licenceUntil'))
			order by c.id
			limit 200
			for update of c skip locked
		`);
		for (const { id, engagement_id, round: reached } of due) {
			const [contract] = await tx
				.update(locumContracts)
				.set({ councilReminders: reached })
				.where(eq(locumContracts.id, id))
				.returning();
			const [engagement] = await tx
				.select()
				.from(locumEngagements)
				.where(eq(locumEngagements.id, engagement_id));
			if (!contract || !engagement) continue;
			const notice = {
				kind: "locum_contract_council",
				dedupeKey: `${id}:${contract.version}:council:${reached}`,
				nowMs,
			} as const;
			if (!contract.practiceSentOn) await tellOfContract(tx, engagement, "practice", notice);
			const student = isStudent((contract.content as ContractContent).locum);
			if (!contract.locumSentOn && !student) await tellOfContract(tx, engagement, "locum", notice);
		}
		return due.length;
	});
}

/**
 * The contracts of the person's replacements on both sides, as they may read them (never the
 * practice's drafts for the locum), with their trail. The PDFs are downloaded from their page.
 */
export async function exportContracts(
	db: Executor,
	input: { userId: string; ownedOrganizationIds: readonly string[] },
) {
	const contracts = await db.execute<{ id: string } & Record<string, unknown>>(sql`
		select c.id, c.engagement_id as "engagementId", x.side, c.amends_id as "amendsId", c.status,
			c.version, c.template_version as "templateVersion",
			case when x.side = 'practice' or c.status <> 'draft' then c.content end as content,
			c.document_sha256 as "documentSha256", c.signed_sha256 as "signedSha256",
			c.proposed_at as "proposedAt", c.concluded_at as "concludedAt",
			c.change_request as "changeRequest", c.change_requested_by as "changeRequestedBy",
			case x.side when 'practice' then c.practice_sent_on else c.locum_sent_on end
				as "sentToCouncilOn",
			case x.side when 'practice' then c.practice_keeps else c.locum_keeps end as "kept",
			c.created_at as "createdAt",
			(select json_agg(json_build_object('version', v.version, 'kind', v.kind, 'side', v.side,
				'at', v.at, 'documentSha256', v.document_sha256, 'templateVersion', v.template_version,
				'signerName', v.signer_name) order by v.id)
				from locum.contract_events v where v.contract_id = c.id) as events
		from locum.contracts c
		join (
			select e.id, 'locum' as side from locum.engagements e
				join locum.profiles f on f.id = e.profile_id where f.user_id = ${input.userId}
			union all
			select e.id, 'practice' from locum.engagements e
				where e.organization_id = any (array[${sql.join(
					input.ownedOrganizationIds.map((id) => sql`${id}`),
					sql`, `,
				)}]::text[])
		) x on x.id = c.engagement_id
		where x.side = 'practice' or c.version > 0
		order by c.created_at, c.id
	`);
	return {
		contracts: [...contracts].map((row) => ({ reference: contractReference(row.id), ...row })),
	};
}

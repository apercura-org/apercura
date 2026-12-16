import "server-only";
import { type EngagementStatus, engagementStatusOn } from "@apercura/core/locum";
import {
	type ContractSide,
	councilMessage,
	isConcluded,
	isStudent,
} from "@apercura/core/locum/contract";
import { type LocalDate, parseLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { locumContractEvents, locumContracts } from "@apercura/db/schema";
import { asc, inArray, sql } from "drizzle-orm";
import { LOCUM_RETENTION, retentionMonths } from "~/server/retention-config";
import { todayIn } from "./clock";
import {
	type ContractEventRow,
	type ContractParty,
	type ContractRow,
	contentOf,
	engagementFacts,
	engagementOf,
	isIncomplete,
	latestConcluded,
	signatureRefusal,
	statusOf,
	visibleContracts,
} from "./contracts";
import { workedLists } from "./engagement-days";
import { contractReference } from "./notices";

/** One month after a contract is signed: the limit of the Code de la santé publique (L.4113-9). */
export const councilDeadline = (signedOn: LocalDate): LocalDate =>
	parseLocalDate(signedOn).add({ months: 1 }).toString();

/**
 * Everything the contract page shows one side: the facts of the engagement, then its contracts,
 * the latest first. The locum never sees a draft's text, only that the practice is changing it.
 */
export async function engagementContracts(
	db: Database,
	input: { party: ContractParty; engagementId: string; nowMs: number },
) {
	const { party } = input;
	const engagement = await engagementOf(db, party, input.engagementId);
	const rows = await db
		.select()
		.from(locumContracts)
		.where(visibleContracts(engagement.id, party.side))
		.orderBy(sql`${locumContracts.createdAt} desc`, asc(locumContracts.id));
	const events = rows.length
		? await db
				.select()
				.from(locumContractEvents)
				.where(
					inArray(
						locumContractEvents.contractId,
						rows.map((row) => row.id),
					),
				)
				.orderBy(asc(locumContractEvents.id))
		: [];
	const latest = await latestConcluded(db, engagement.id);
	const replacedId = rows[0]?.replacedPractitionerId ?? null;
	const facts = await engagementFacts(db, engagement, replacedId);
	const zone = engagement.timeZone;
	return {
		engagementId: engagement.id,
		side: party.side,
		status: engagementStatusOn(
			{ status: engagement.status as EngagementStatus, endsOn: engagement.endsOn },
			todayIn(zone, input.nowMs),
		),
		today: todayIn(zone, input.nowMs),
		timeZone: zone,
		profession: facts.profession,
		startsOn: engagement.startsOn,
		endsOn: engagement.endsOn,
		/** The days worked before a cancellation, once both sides agree on them. */
		workedDays:
			engagement.status === "cancelled"
				? ((await workedLists(db, engagement.id)).agreed?.days ?? null)
				: null,
		facts,
		/** The rate agreed on with the replacement, to start the form from and to compare with. */
		agreed: {
			retrocessionPercent: engagement.retrocessionPercent,
			dailyMinimumCents: engagement.dailyMinimumCents,
		},
		/** Only the person named in the contract signs; before one exists, nobody is refused. */
		signatureRefusal: rows[0]
			? await signatureRefusal(db, { party, engagement, replacedId, nowMs: input.nowMs })
			: null,
		contracts: rows.map((row) =>
			contractView(
				row,
				events.filter((event) => event.contractId === row.id),
				{ side: party.side, zone, isLatest: row.id === latest?.id },
			),
		),
		/** Day the replacement and its contracts are deleted, unless a side keeps them longer. */
		deletedAfter: parseLocalDate(engagement.endsOn)
			.add({ months: retentionMonths(LOCUM_RETENTION) })
			.toString(),
		kept: {
			mine: rows.some((row) => (party.side === "practice" ? row.practiceKeeps : row.locumKeeps)),
			other: rows.some((row) => (party.side === "practice" ? row.locumKeeps : row.practiceKeeps)),
		},
	};
}
export type EngagementContracts = Awaited<ReturnType<typeof engagementContracts>>;

function contractView(
	row: ContractRow,
	events: readonly ContractEventRow[],
	options: { side: ContractSide; zone: string; isLatest: boolean },
) {
	const { side, zone } = options;
	const status = statusOf(row);
	const content = contentOf(row);
	const concluded = isConcluded(status) && row.concludedAt;
	const signedOn = concluded ? todayIn(zone, concluded.getTime()) : null;
	const readable = side === "practice" || status !== "draft";
	return {
		id: row.id,
		reference: contractReference(row.id),
		status,
		version: row.version,
		/** When the draft was read: a change made since is refused. */
		seenAt: row.updatedAt.getTime(),
		amends: content.amends,
		content: readable ? content : null,
		incomplete: isIncomplete(content),
		documentSha256: row.documentSha256,
		templateVersion: row.templateVersion,
		proposedAt: row.proposedAt,
		/** What the other side, or this one, asked to change. */
		change: row.changeRequest
			? { text: row.changeRequest, by: row.changeRequestedBy as ContractSide }
			: null,
		signatures: events
			.filter((event) => event.kind === "signed" && event.version === row.version)
			.map((event) => ({ side: event.side as ContractSide, name: event.signerName, at: event.at })),
		history: events.map((event) => ({
			kind: event.kind,
			side: event.side as ContractSide,
			version: event.version,
			at: event.at,
		})),
		/** An amendment replaces it once concluded too: only the latest may be amended. */
		isLatest: options.isLatest,
		/** What is left to do with the councils, once concluded. */
		council: signedOn
			? {
					/** The locum is a student: only the replaced practitioner has a council to write to. */
					student: isStudent(content.locum),
					deadline: councilDeadline(signedOn),
					mine: side === "practice" ? row.practiceSentOn : row.locumSentOn,
					other: side === "practice" ? row.locumSentOn : row.practiceSentOn,
					message: councilMessage(content, side),
				}
			: null,
	};
}

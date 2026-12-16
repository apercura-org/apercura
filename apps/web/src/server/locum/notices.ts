import "server-only";
import { isUrgent, type LocumParty, otherParty } from "@apercura/core/locum";
import { locumProfiles } from "@apercura/db/schema";
import { inArray, sql } from "drizzle-orm";
import type { Permissions } from "~/server/auth/access";
import type { Transaction } from "~/server/db-executor";
import { type NotifyInput, notify } from "~/server/notifications/notify";

/*
 * What the two sides of a replacement are told of. A notification carries the first day of the
 * mission and nothing else: who, where and why are on the page it opens, behind its own checks.
 * Messages have their own (`messages.ts`): who wrote, and never what.
 */

export const missionPath = (missionId: string) => `/pro/remplacements/missions/${missionId}`;
export const engagementPath = (engagementId: string) =>
	`/pro/remplacements/engagements/${engagementId}`;
export const conversationPath = (conversationId: string) =>
	`/pro/remplacements/messages/${conversationId}`;
export const contractPath = (engagementId: string) => `${engagementPath(engagementId)}/contrat`;
/** The reference printed on a contract. Not in ./contracts: the jobs read it, and need no PDF. */
export const contractReference = (id: string) => `REM-${id.slice(0, 8).toUpperCase()}`;
export const statementPath = (statementId: string) => `/pro/remplacements/releves/${statementId}`;

/** Kinds about one mission or one replacement: all of them carry its first day. */
type LocumNoticeKind = Exclude<
	Extract<NotifyInput["kind"], `locum_${string}`>,
	"locum_missions" | "locum_message"
>;

interface Notice {
	kind: LocumNoticeKind;
	path: string;
	dedupeKey: string;
	params: { startsOn: string };
	urgent: boolean;
}

/** The notice of something that happened to a mission; emailed at once when it starts soon. */
export function notice(
	kind: LocumNoticeKind,
	mission: { startsOn: string; timeZone: string },
	to: { path: string; dedupeKey: string },
	nowMs: number,
): Notice {
	return {
		...to,
		kind,
		params: { startsOn: mission.startsOn },
		urgent: isUrgent({ date: mission.startsOn, part: "full" }, mission.timeZone, nowMs),
	};
}

export async function tellLocums(tx: Transaction, profileIds: readonly string[], event: Notice) {
	if (profileIds.length === 0) return;
	const rows = await tx
		.select({ userId: locumProfiles.userId })
		.from(locumProfiles)
		.where(inArray(locumProfiles.id, [...profileIds]));
	await notify(tx, { ...event, to: rows.map((row) => row.userId) });
}

type LocumAction = NonNullable<Permissions["locum"]>[number];

/** The practice's members whose role allows `action`: by default, whoever reads its replacements. */
export async function tellPractice(
	tx: Transaction,
	organizationId: string,
	event: Notice,
	action: LocumAction = "read",
) {
	await notify(tx, { ...event, to: { membersWho: { locum: [action] } }, organizationId });
}

interface EngagementSides {
	id: string;
	organizationId: string | null;
	profileId: string | null;
	startsOn: string;
	timeZone: string;
}

/** Tells the side across from `from`, if it is still there to be told. */
async function tellAcross(
	tx: Transaction,
	{ organizationId, profileId }: EngagementSides,
	from: LocumParty,
	event: Notice,
	action?: LocumAction,
) {
	if (from === "locum") {
		if (organizationId) await tellPractice(tx, organizationId, event, action);
	} else if (profileId) {
		await tellLocums(tx, [profileId], event);
	}
}

/** Tells the side that did not end a replacement. */
export async function tellOtherSide(
	tx: Transaction,
	engagement: EngagementSides,
	endedBy: LocumParty,
	nowMs: number,
) {
	const event = notice(
		"locum_engagement_cancelled",
		engagement,
		{
			path: engagementPath(engagement.id),
			dedupeKey: `locum-engagement:${engagement.id}:cancelled`,
		},
		nowMs,
	);
	await tellAcross(tx, engagement, endedBy, event);
}

/**
 * Tells the side across from `by` what became of a statement. In a practice, a statement to answer
 * goes to those who may answer it, the rest to those who prepare statements. Never urgent: the
 * replacement has taken place.
 */
export async function tellOfStatement(
	tx: Transaction,
	engagement: EngagementSides,
	by: LocumParty,
	event: {
		kind: Extract<
			LocumNoticeKind,
			`locum_statement_${string}` | "locum_fee_note_issued" | "locum_credit_note_issued"
		>;
		statementId: string;
		/** The revision the event made; a note is issued once, on one that no longer moves. */
		revision: number;
	},
) {
	const { kind, statementId, revision } = event;
	await tellAcross(
		tx,
		engagement,
		by,
		{
			kind,
			path: statementPath(statementId),
			dedupeKey: `${kind}:${statementId}:${revision}`,
			params: { startsOn: engagement.startsOn },
			urgent: false,
		},
		kind === "locum_statement_sent" || kind === "locum_statement_corrected" ? "engage" : "write",
	);
}

/**
 * Tells the side across from `by` about the days worked before a cancellation: a list to confirm,
 * in a practice to those who may, or that its own was confirmed. Never urgent: they are over.
 */
export async function tellOfWorkedDays(
	tx: Transaction,
	engagement: EngagementSides,
	by: LocumParty,
	{
		kind,
		listId,
	}: {
		kind: Extract<LocumNoticeKind, `locum_worked_days_${string}`>;
		listId: string;
	},
) {
	await tellAcross(
		tx,
		engagement,
		by,
		{
			kind,
			path: engagementPath(engagement.id),
			dedupeKey: `${kind}:${listId}`,
			params: { startsOn: engagement.startsOn },
			urgent: false,
		},
		kind === "locum_worked_days_proposed" ? "engage" : "write",
	);
}

/** Who in a practice a step of a contract calls: a change is made by whoever prepares the draft. */
const CONTRACT_ACTIONS = {
	locum_contract_proposed: "engage",
	locum_contract_completed: "engage",
	locum_contract_change: "write",
	locum_contract_partly_signed: "engage",
	locum_contract_signed: "write",
	locum_contract_council: "engage",
} as const satisfies Partial<Record<LocumNoticeKind, LocumAction>>;

/** Tells one side (`to`) about a contract. The page is the replacement's: it holds them all. */
export async function tellOfContract(
	tx: Transaction,
	engagement: EngagementSides,
	to: LocumParty,
	event: { kind: keyof typeof CONTRACT_ACTIONS; dedupeKey: string; nowMs: number },
) {
	await tellAcross(
		tx,
		engagement,
		otherParty(to),
		notice(
			event.kind,
			engagement,
			{ path: contractPath(engagement.id), dedupeKey: `locum-contract:${event.dedupeKey}` },
			event.nowMs,
		),
		CONTRACT_ACTIONS[event.kind],
	);
}

/**
 * Forgets what was told of statements that are drafts again or gone: their page no longer opens,
 * and an e-mail not sent yet would lead to it.
 */
export async function dropStatementNotices(tx: Transaction, statementIds: readonly string[]) {
	if (statementIds.length === 0) return;
	await tx.execute(sql`
		delete from directory.notifications where path in (${sql.join(
			statementIds.map((id) => sql`${statementPath(id)}`),
			sql`, `,
		)})
	`);
}

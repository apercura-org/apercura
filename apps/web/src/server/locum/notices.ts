import "server-only";
import { isUrgent } from "@apercura/core/locum";
import { locumProfiles } from "@apercura/db/schema";
import { inArray } from "drizzle-orm";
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

/** Every member who may read the practice's replacements. */
export async function tellPractice(tx: Transaction, organizationId: string, event: Notice) {
	await notify(tx, { ...event, to: { membersWho: { locum: ["read"] } }, organizationId });
}

/** Tells the side that did not end a replacement, if it is still there to be told. */
export async function tellOtherSide(
	tx: Transaction,
	engagement: {
		id: string;
		organizationId: string | null;
		profileId: string | null;
		startsOn: string;
		timeZone: string;
	},
	endedBy: "practice" | "locum",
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
	if (endedBy === "locum") {
		if (engagement.organizationId) await tellPractice(tx, engagement.organizationId, event);
	} else if (engagement.profileId) {
		await tellLocums(tx, [engagement.profileId], event);
	}
}

import "server-only";
import type { Permissions } from "~/server/auth/access";
import type { Transaction } from "~/server/db-executor";
import { type NotifyInput, notify } from "~/server/notifications/notify";

/*
 * What the two sides of an opening are told of. A notification says what happened and nothing
 * else, not even the kind or the town: the page it opens says the rest behind its own checks.
 */

export const openingPath = (openingId: string) => `/pro/collaborations/${openingId}`;

type OpeningNoticeKind = Extract<NotifyInput["kind"], `opening_${string}`>;

interface Notice {
	kind: OpeningNoticeKind;
	openingId: string;
	dedupeKey: string;
}

const event = ({ kind, openingId, dedupeKey }: Notice) => ({
	kind,
	params: {},
	path: openingPath(openingId),
	dedupeKey,
});

export const tellPerson = (tx: Transaction, userIds: readonly string[], notice: Notice) =>
	notify(tx, { ...event(notice), to: userIds });

/** The members whose role allows `action` on the practice's openings. */
export const tellPractice = (
	tx: Transaction,
	organizationId: string,
	action: NonNullable<Permissions["locum"]>[number],
	notice: Notice,
) => notify(tx, { ...event(notice), to: { membersWho: { locum: [action] } }, organizationId });

import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { notificationDeliveries, pushSubscriptions } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { LEASE_MS, retryDelay } from "~/server/booking/outbox-worker";
import { at } from "~/server/booking/sql-time";
import type { DeliveryResult } from "./email";
import { DEFAULT_CHANNELS, type NotificationTopic } from "./kinds";
import { notificationHref } from "./links";
import { ForbiddenEndpointError, PUSH_TTL_MS, type PushSender } from "./push-sender";
import { messageLocale, notificationText } from "./text";

/** Messages sent side by side: each one waits for a push service, ten seconds at most. */
const BATCH = 20;
/** Bounds one run; the next tick goes on where this one stopped. */
const MAX_BATCHES = 50;

type PushRow = {
	id: string;
	attempts: number;
	notification_id: string;
	topic: NotificationTopic;
	kind: string;
	params: unknown;
	path: string;
	urgent: boolean;
	locale: string;
	wanted: boolean | null;
	/** The account may still be told, and the event is recent and unread. */
	current: boolean;
	subscription_id: string | null;
	endpoint: string | null;
	p256dh: string | null;
	auth: string | null;
};

export type PushVerdict = "sent" | "gone" | "retry" | "dead";

/** What an answer of a push service means (RFC 8030 § 5, § 7.3, and § 8.4 for the limits). */
export function pushVerdict(status: number): PushVerdict {
	if (status >= 200 && status < 300) return "sent";
	if (status === 404 || status === 410) return "gone";
	return status === 429 || status >= 500 ? "retry" : "dead";
}

/** A failure as stored: the error's name and system code, never its message (it may quote the endpoint). */
function errorSummary(error: unknown): string {
	if (!(error instanceof Error)) return "Unknown error";
	const { code } = (error.cause ?? error) as { code?: unknown };
	return [error.name, typeof code === "string" && /^[A-Z][A-Z0-9_]{1,40}$/.test(code) ? code : ""]
		.filter(Boolean)
		.join(" ");
}

/** The message of the service worker: what the lock screen shows, and the page it opens. */
export function pushPayload(
	row: Pick<PushRow, "notification_id" | "kind" | "params" | "path" | "locale">,
): string {
	const locale = messageLocale(row.locale);
	return JSON.stringify({
		...notificationText(locale, row.kind, row.params),
		lang: locale,
		// The same notification never shows twice on a device.
		tag: row.notification_id,
		url: notificationHref(locale, row.path),
	});
}

/**
 * Claims due messages in one short statement (`SKIP LOCKED`, two-minute lease), as the booking
 * outbox does, with what decides at that moment whether each one is still worth sending.
 */
async function claim(db: Database, nowMs: number, leaseToken: string) {
	return [
		...(await db.execute<PushRow>(sql`
			with due as (
				select id from directory.notification_deliveries
				where channel = 'push'
					and ((status = 'pending' and next_attempt_at <= ${at(nowMs)})
						or (status = 'sending' and lease_until < ${at(nowMs)}))
				order by next_attempt_at
				limit ${BATCH}
				for update skip locked
			), claimed as (
				update directory.notification_deliveries d
				set status = 'sending', lease_token = ${leaseToken}::uuid,
					lease_until = ${at(nowMs + LEASE_MS)}, attempts = d.attempts + 1
				from due
				where d.id = due.id
				returning d.id, d.attempts, d.notification_id, d.subscription_id
			)
			select claimed.*, n.topic, n.kind, n.params, n.path, n.urgent, u.locale, p.push as wanted,
				s.endpoint, s.p256dh, s.auth,
				(u.frozen_at is null and n.read_at is null
					and n.created_at > ${at(nowMs - PUSH_TTL_MS)}
					and (n.organization_id is null or exists (
						select 1 from directory.member m
						where m.organization_id = n.organization_id and m.user_id = n.user_id
					))) as current
			from claimed
			join directory.notifications n on n.id = claimed.notification_id
			join directory."user" u on u.id = n.user_id
			left join directory.push_subscriptions s
				on s.id = claimed.subscription_id and s.user_id = n.user_id
			left join directory.notification_preferences p on p.user_id = u.id and p.topic = n.topic
		`)),
	];
}

async function deliver(
	db: Database,
	row: PushRow,
	leaseToken: string,
	options: { now: () => number; send: PushSender; random?: () => number },
): Promise<keyof DeliveryResult> {
	const finish = (set: Partial<typeof notificationDeliveries.$inferInsert>) =>
		db
			.update(notificationDeliveries)
			.set({ leaseToken: null, leaseUntil: null, ...set })
			.where(
				and(
					eq(notificationDeliveries.id, row.id),
					eq(notificationDeliveries.leaseToken, leaseToken),
				),
			);
	const finishedAt = () => new Date(options.now());
	const { subscription_id: device, endpoint, p256dh, auth } = row;
	const wanted = row.wanted ?? DEFAULT_CHANNELS[row.topic].push;
	if (!row.current || !wanted || !device || !endpoint || !p256dh || !auth) {
		await finish({ status: "skipped", finishedAt: finishedAt() });
		return "skipped";
	}

	let verdict: PushVerdict;
	let lastError: string | null = null;
	let retryAfterMs = 0;
	try {
		const answer = await options.send({
			endpoint,
			p256dh,
			auth,
			payload: pushPayload(row),
			urgent: row.urgent,
		});
		verdict = pushVerdict(answer.status);
		retryAfterMs = answer.retryAfterMs ?? 0;
		if (verdict !== "sent") lastError = `HTTP ${answer.status}`;
	} catch (error) {
		verdict = error instanceof ForbiddenEndpointError ? "gone" : "retry";
		lastError = errorSummary(error);
	}

	if (verdict === "sent") {
		await finish({ status: "sent", finishedAt: finishedAt(), lastError });
		await db
			.update(pushSubscriptions)
			.set({ lastUsedAt: finishedAt() })
			.where(eq(pushSubscriptions.id, device));
		return "sent";
	}
	const delay = verdict === "retry" ? retryDelay(row.attempts, options.random) : null;
	if (delay !== null) {
		// A service that asks for more time gets it; past a day the message is dropped anyway.
		const wait = Math.max(delay, Math.min(retryAfterMs, PUSH_TTL_MS));
		await finish({ status: "pending", lastError, nextAttemptAt: new Date(options.now() + wait) });
		return "retried";
	}
	await finish({ status: "dead", finishedAt: finishedAt(), lastError });
	if (verdict === "gone") {
		// The person removed the permission or the browser: nothing will ever arrive there again.
		await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, device));
	}
	return "dead";
}

/** Sends every due push message, batch after batch. */
export async function deliverPushes(
	db: Database,
	options: { now: () => number; send: PushSender; random?: () => number },
): Promise<DeliveryResult> {
	const result: DeliveryResult = { sent: 0, skipped: 0, retried: 0, dead: 0 };
	for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
		const leaseToken = randomUUID();
		const rows = await claim(db, options.now(), leaseToken);
		const outcomes = await Promise.all(rows.map((row) => deliver(db, row, leaseToken, options)));
		for (const outcome of outcomes) result[outcome] += 1;
		if (rows.length < BATCH) break;
	}
	return result;
}

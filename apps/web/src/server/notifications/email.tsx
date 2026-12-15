import { randomUUID } from "node:crypto";
import type { Database } from "@apercura/db";
import { notificationDeliveries } from "@apercura/db/schema";
import { render } from "@react-email/render";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { NotificationEmail } from "~/emails/notification-email";
import { messagesFor } from "~/i18n/catalogs";
import { siteOrigin } from "~/lib/site-url";
import type { RenderedMail } from "~/server/booking/mail-content";
import {
	LEASE_MS,
	type MailTransport,
	PermanentMailError,
	RETRY_DELAYS_MS,
	retryDelay,
	smtpTransport,
} from "~/server/booking/outbox-worker";
import { at } from "~/server/booking/sql-time";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { DEFAULT_CHANNELS, type NotificationTopic } from "./kinds";
import { emailLinks, notificationHref } from "./links";
import { messageLocale, notificationsTranslator, notificationText } from "./text";

/** A topic emails an account at most this often, urgent events aside. */
export const EMAIL_INTERVAL_MS = 3_600_000;
/** Bounds one run; the next tick goes on where this one stopped. */
const MAX_EMAILS = 500;
/** A row taken this many times without an end (a crash while sending) is given up. */
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/** An email row not sent yet, as the planner sees it. */
export interface WaitingEmail {
	id: string;
	urgent: boolean;
	/** Already read in the app. */
	read: boolean;
	attempts: number;
	nextAttemptAt: number;
	/** End of the lease of a worker sending it, null when none is. */
	leaseUntil: number | null;
}

export interface EmailPlan {
	/** Gathered in one email now. */
	send: string[];
	/** No longer worth an email. */
	skip: string[];
	dead: string[];
	/** Put off until then: the topic's hour is not over. */
	defer: { ids: string[]; until: number } | null;
}

/**
 * What to do with the waiting emails of one account and topic. Due rows leave together, one
 * email an hour at most; an urgent one leaves at once and takes along what was waiting for the
 * hour to end. A row being retried keeps its own delay.
 */
export function planEmail(
	rows: readonly WaitingEmail[],
	lastSentAt: number | null,
	nowMs: number,
): EmailPlan {
	const plan: EmailPlan = { send: [], skip: [], dead: [], defer: null };
	const sending = rows.filter((row) => row.leaseUntil !== null && row.leaseUntil > nowMs);
	const waiting = rows.filter((row) => !sending.includes(row));
	plan.skip = waiting.filter((row) => row.read).map((row) => row.id);
	plan.dead = waiting
		.filter((row) => !row.read && row.attempts >= MAX_ATTEMPTS)
		.map((row) => row.id);
	const live = waiting.filter((row) => !row.read && row.attempts < MAX_ATTEMPTS);
	const due = live.filter((row) => row.leaseUntil !== null || row.nextAttemptAt <= nowMs);
	if (due.length === 0) return plan;
	// Another worker's email is leaving now: it counts as the last one.
	const last = sending.length > 0 ? nowMs : lastSentAt;
	const until = last === null ? nowMs : last + EMAIL_INTERVAL_MS;
	if (until > nowMs && !due.some((row) => row.urgent)) {
		plan.defer = { ids: due.map((row) => row.id), until };
		return plan;
	}
	plan.send = live.filter((row) => due.includes(row) || row.attempts === 0).map((row) => row.id);
	return plan;
}

type EmailRow = {
	id: string;
	notification_id: string;
	kind: string;
	params: unknown;
	path: string;
	urgent: boolean;
	read: boolean;
	attempts: number;
	next_attempt_at: Date;
	lease_until: Date | null;
	member: boolean;
};

interface Digest {
	userId: string;
	topic: NotificationTopic;
	email: string;
	locale: string;
	leaseToken: string;
	rows: EmailRow[];
}

export interface DeliveryResult {
	sent: number;
	skipped: number;
	retried: number;
	dead: number;
}

const asMs = (value: Date | string) => new Date(value).getTime();

/**
 * Takes the next due email: one account and topic, in one short transaction that locks the
 * account, so that two workers never send two emails for the same hour. The account is checked
 * here, right before sending: still there, not frozen, still wanting the emails, and still a
 * member of the practice the event belongs to. `undefined` when nothing is due; a null digest
 * when what was due needed no email.
 */
async function takeDigest(
	db: Database,
	nowMs: number,
	result: DeliveryResult,
): Promise<{ digest: Digest | null } | undefined> {
	return db.transaction(async (tx) => {
		const [group] = await tx.execute<{
			user_id: string;
			topic: NotificationTopic;
			email: string;
			locale: string;
			wanted: boolean | null;
			reachable: boolean;
		}>(sql`
			select u.id as user_id, n.topic, u.email, u.locale, p.email as wanted,
				(u.frozen_at is null and u.email_verified) as reachable
			from directory.notification_deliveries d
			join directory.notifications n on n.id = d.notification_id
			join directory."user" u on u.id = n.user_id
			left join directory.notification_preferences p on p.user_id = u.id and p.topic = n.topic
			where d.channel = 'email'
				and ((d.status = 'pending' and d.next_attempt_at <= ${at(nowMs)})
					or (d.status = 'sending' and d.lease_until < ${at(nowMs)}))
			order by n.urgent desc, d.next_attempt_at
			limit 1
			for no key update of u skip locked
		`);
		if (!group) return undefined;
		const { user_id: userId, topic } = group;
		const rows = [
			...(await tx.execute<EmailRow>(sql`
				select d.id, d.notification_id, n.kind, n.params, n.path, n.urgent,
					n.read_at is not null as read, d.attempts, d.next_attempt_at, d.lease_until,
					(n.organization_id is null or exists (
						select 1 from directory.member m
						where m.organization_id = n.organization_id and m.user_id = n.user_id
					)) as member
				from directory.notification_deliveries d
				join directory.notifications n on n.id = d.notification_id
				where n.user_id = ${userId} and n.topic = ${topic}
					and d.channel = 'email' and d.status in ('pending', 'sending')
				order by n.created_at, n.id
			`)),
		];
		const [last] = await tx.execute<{ sent_at: Date | null }>(sql`
			select max(d.finished_at) as sent_at
			from directory.notification_deliveries d
			join directory.notifications n on n.id = d.notification_id
			where n.user_id = ${userId} and n.topic = ${topic}
				and d.channel = 'email' and d.status = 'sent'
		`);
		const wanted = group.reachable && (group.wanted ?? DEFAULT_CHANNELS[topic].email);
		const plan = planEmail(
			rows.map((row) => ({
				id: row.id,
				urgent: row.urgent,
				read: row.read || !row.member || !wanted,
				attempts: row.attempts,
				nextAttemptAt: asMs(row.next_attempt_at),
				leaseUntil: row.lease_until === null ? null : asMs(row.lease_until),
			})),
			last?.sent_at ? asMs(last.sent_at) : null,
			nowMs,
		);
		const set = async (
			ids: string[],
			values: Partial<typeof notificationDeliveries.$inferInsert>,
		) => {
			if (ids.length === 0) return;
			await tx
				.update(notificationDeliveries)
				.set({ leaseToken: null, leaseUntil: null, ...values })
				.where(inArray(notificationDeliveries.id, ids));
		};
		const now = new Date(nowMs);
		await set(plan.skip, { status: "skipped", finishedAt: now });
		await set(plan.dead, { status: "dead", finishedAt: now });
		if (plan.defer) {
			await set(plan.defer.ids, { status: "pending", nextAttemptAt: new Date(plan.defer.until) });
		}
		result.skipped += plan.skip.length;
		result.dead += plan.dead.length;
		if (plan.send.length === 0) return { digest: null };
		const leaseToken = randomUUID();
		await tx
			.update(notificationDeliveries)
			.set({
				status: "sending",
				leaseToken,
				leaseUntil: new Date(nowMs + LEASE_MS),
				attempts: sql`${notificationDeliveries.attempts} + 1`,
			})
			.where(inArray(notificationDeliveries.id, plan.send));
		return {
			digest: {
				userId,
				topic,
				email: group.email,
				locale: group.locale,
				leaseToken,
				rows: rows.filter((row) => plan.send.includes(row.id)),
			},
		};
	});
}

async function composeDigest(digest: Digest): Promise<RenderedMail> {
	const locale = messageLocale(digest.locale);
	const t = notificationsTranslator(locale);
	const common = createTranslator({
		locale,
		messages: messagesFor(locale),
		namespace: "auth.email",
	});
	const links = emailLinks(locale, digest);
	const items = digest.rows.map((row) => ({
		id: row.id,
		...notificationText(locale, row.kind, row.params),
	}));
	const [only, ...others] = digest.rows;
	const single = others.length === 0 && only;
	const topic = t(`topics.${digest.topic}.name`);
	const title = single
		? (items[0]?.title ?? "")
		: t("email.several", { count: items.length, topic });
	const email = (
		<NotificationEmail
			lang={locale}
			wordmark={common("wordmark")}
			runningHead={common("runningHead")}
			footer={common("footer")}
			title={title}
			items={items}
			action={
				single
					? {
							label: t("email.open"),
							url: `${siteOrigin()}${notificationHref(locale, single.path)}`,
						}
					: { label: t("email.openAll"), url: links.page }
			}
			reason={t("email.reason", { topic })}
			preferences={{ label: t("email.preferences"), url: links.preferences }}
			unsubscribe={{ label: t("email.unsubscribe", { topic }), url: links.unsubscribe }}
		/>
	);
	return {
		to: [digest.email],
		subject: title,
		html: await render(email),
		text: await render(email, { plainText: true }),
		headers: {
			"List-Unsubscribe": `<${links.oneClick}>`,
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		},
	};
}

/** Sends every due email, one account and topic at a time. */
export async function deliverEmails(
	db: Database,
	options: { now: () => number; transport?: MailTransport; random?: () => number },
): Promise<DeliveryResult> {
	const result: DeliveryResult = { sent: 0, skipped: 0, retried: 0, dead: 0 };
	for (let round = 0; round < MAX_EMAILS; round += 1) {
		const taken = await takeDigest(db, options.now(), result);
		if (!taken) break;
		const { digest } = taken;
		if (!digest) continue;
		const finish = (ids: string[], set: Partial<typeof notificationDeliveries.$inferInsert>) =>
			db
				.update(notificationDeliveries)
				.set({ leaseToken: null, leaseUntil: null, ...set })
				.where(
					and(
						inArray(notificationDeliveries.id, ids),
						eq(notificationDeliveries.leaseToken, digest.leaseToken),
					),
				);
		const ids = digest.rows.map((row) => row.id);
		try {
			const transport = options.transport ?? (await smtpTransport());
			await transport(await composeDigest(digest));
			await finish(ids, {
				status: "sent",
				finishedAt: new Date(options.now()),
				lastError: null,
			});
			result.sent += 1;
		} catch (error) {
			// Never the SMTP reply itself: it quotes the address.
			const lastError = mailErrorSummary(error);
			const permanent = error instanceof PermanentMailError;
			// `attempts` as read before this one.
			const retried = digest.rows.filter(
				(row) => !permanent && retryDelay(row.attempts + 1) !== null,
			);
			const dead = ids.filter((id) => !retried.some((row) => row.id === id));
			if (dead.length > 0) {
				await finish(dead, { status: "dead", finishedAt: new Date(options.now()), lastError });
			}
			if (retried.length > 0) {
				// One delay for all of them, so that they leave again as one email.
				const attempts = Math.max(...retried.map((row) => row.attempts + 1));
				const delay = retryDelay(attempts, options.random) ?? 0;
				await finish(
					retried.map((row) => row.id),
					{ status: "pending", lastError, nextAttemptAt: new Date(options.now() + delay) },
				);
			}
			result.dead += dead.length;
			result.retried += retried.length;
		}
	}
	return result;
}

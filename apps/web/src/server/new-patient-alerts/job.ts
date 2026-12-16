import {
	type FoundOpening,
	groupOpenings,
	NEW_PATIENT_ALERT_MESSAGE_GAP_MS,
	NEW_PATIENT_ALERT_REPEAT_DAYS,
	newPatientAlertOverSince,
	newPatientAlertRenewalSince,
} from "@apercura/core/new-patient-alerts";
import type { Database, Sql } from "@apercura/db";
import { toLocale } from "~/i18n/locales";
import { type MailTransport, PermanentMailError } from "~/server/booking/outbox-worker";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { openAlertEmail } from "./address";
import { ALERT_LIMITS, newPatientAlertsEnabled } from "./config";
import { eraseRecipient, sweepNewPatientAlerts } from "./lifecycle";
import { type FoundPage, sendFound, sendRenewal } from "./mail";
import { refreshOpenings } from "./openings";
import type { AlertPlace } from "./places";

const DAY_MS = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** An address held while its message is prepared, with what to write back if it does not leave. */
type Taken<T> = {
	recipientId: string;
	email: string;
	locale: ReturnType<typeof toLocale>;
	content: T;
	/** Gives the message's slot back: the next run tries again. */
	giveBack: () => Promise<void>;
};

type AlertRow = AlertPlace & {
	alertId: string;
	listingSlug: string;
	radiusKm: number;
	locale: string;
	confirmedMs: string;
	checkedAt: string;
};

/** The address may be written to: not within a day of its last message. */
const mayWrite = (sql: Sql, nowMs: number) => sql`(r.last_message_at IS NULL
	OR r.last_message_at <= ${iso(nowMs - NEW_PATIENT_ALERT_MESSAGE_GAP_MS)}::timestamptz)`;

/** An alert `a` in force. */
const inForce = (sql: Sql, nowMs: number) => sql`(a.status = 'active'
	AND a.confirmed_at > ${iso(newPatientAlertOverSince(nowMs))}::timestamptz)`;

/**
 * The openings an alert `a` around the town `c` has not dealt with, within its distance: as the
 * crow flies, the limit itself included.
 */
const newsOf = (sql: Sql) => sql`
	care.new_patient_openings o
	JOIN directory.practitioners p ON p.id = o.practitioner_id
	JOIN directory.sites s ON s.id = o.site_id
	JOIN care.new_patient_alerts a ON a.listing_slug = p.listing_slug AND a.checked_at < o.opened_at
	JOIN directory.places c ON c.id = a.place_id
		AND ST_DWithin(s.location, c.centroid, a.radius_km * 1000)
`;

const alertColumns = (sql: Sql) => sql`
	a.id AS "alertId", a.listing_slug AS "listingSlug", a.radius_km AS "radiusKm", a.locale,
	floor(extract(epoch FROM a.confirmed_at) * 1000)::bigint::text AS "confirmedMs",
	a.checked_at::text AS "checkedAt", c.id, c.kind, c.code, c.name,
	c.department_code AS "departmentCode"
`;

const askedFor = ({ listingSlug, radiusKm, id, kind, code, name, departmentCode }: AlertRow) => ({
	listingSlug,
	radiusKm,
	place: { id, kind, code, name, departmentCode },
});

/**
 * Takes the day's message of one address, before it is sent: the openings found since its alerts
 * were last checked, without the pages it was told of in the last 60 days, which count as dealt
 * with. Null when nothing is left to say, or when somebody stopped meanwhile.
 */
async function takeNews(
	db: Database,
	recipientId: string,
	nowMs: number,
): Promise<Taken<Parameters<typeof sendFound>[0]["groups"]> | null> {
	const sql = db.$client;
	const now = iso(nowMs);
	return sql.begin(async (tx) => {
		const [recipient] = await tx<{ emailEnc: string; lastMessageAt: string | null }[]>`
			SELECT r.email_enc AS "emailEnc", r.last_message_at::text AS "lastMessageAt"
			FROM care.new_patient_alert_recipients r
			WHERE r.id = ${recipientId} AND ${mayWrite(sql, nowMs)}
			FOR UPDATE
		`;
		if (!recipient) return null;
		const alerts = await tx<AlertRow[]>`
			SELECT ${alertColumns(sql)}
			FROM care.new_patient_alerts a
			JOIN directory.places c ON c.id = a.place_id
			WHERE a.recipient_id = ${recipientId} AND ${inForce(sql, nowMs)}
			ORDER BY a.confirmed_at DESC, a.id
		`;
		const found = await tx<
			(FoundOpening & Omit<FoundPage, "confirmedMs"> & { confirmedMs: string; told: boolean })[]
		>`
			SELECT a.id AS "alertId", p.id AS "practitionerId", p.slug, p.title_code AS "titleCode",
				p.first_name AS "firstName", p.last_name AS "lastName",
				town.name AS town, town.department_code AS "regionCode",
				ST_Distance(s.location, c.centroid) AS meters, n.status,
				n.as_family_doctor AS "asFamilyDoctor",
				floor(extract(epoch FROM n.confirmed_at) * 1000)::bigint::text AS "confirmedMs",
				EXISTS (
					SELECT 1 FROM care.new_patient_alert_pages t
					WHERE t.recipient_id = a.recipient_id AND t.practitioner_id = p.id
						AND t.sent_at > ${iso(nowMs - NEW_PATIENT_ALERT_REPEAT_DAYS * DAY_MS)}::timestamptz
				) AS told
			FROM ${newsOf(sql)}
			JOIN directory.practitioner_new_patients n ON n.practitioner_id = p.id AND n.site_id = s.id
			LEFT JOIN directory.places town ON town.id = s.place_id
			WHERE a.recipient_id = ${recipientId} AND ${inForce(sql, nowMs)}
		`;
		await tx`
			UPDATE care.new_patient_alerts SET checked_at = ${now}::timestamptz
			WHERE recipient_id = ${recipientId} AND status = 'active'
		`;
		const groups = groupOpenings(
			alerts.map((alert) => alert.alertId),
			found
				.filter((page) => !page.told)
				.map(({ told: _told, confirmedMs, ...page }) => ({
					...page,
					confirmedMs: Number(confirmedMs),
				})),
		).flatMap(({ alertId, pages }) => {
			const alert = alerts.find((row) => row.alertId === alertId);
			return alert ? [{ ...askedFor(alert), pages }] : [];
		});
		if (groups.length === 0) return null;
		const told = groups.flatMap((group) => group.pages.map((page) => page.practitionerId));
		await tx`
			UPDATE care.new_patient_alert_recipients SET last_message_at = ${now}::timestamptz
			WHERE id = ${recipientId}
		`;
		await tx`
			INSERT INTO care.new_patient_alert_pages (recipient_id, practitioner_id, sent_at)
			SELECT ${recipientId}::uuid, unnest(${told}::integer[]), ${now}::timestamptz
			ON CONFLICT (recipient_id, practitioner_id) DO UPDATE SET sent_at = excluded.sent_at
		`;
		return {
			recipientId,
			email: openAlertEmail(recipient.emailEnc, recipientId),
			locale: toLocale(alerts[0]?.locale),
			content: groups,
			giveBack: () =>
				sql.begin(async (undo) => {
					await undo`
						UPDATE care.new_patient_alert_recipients
						SET last_message_at = ${recipient.lastMessageAt}::timestamptz
						WHERE id = ${recipientId}
					`;
					for (const alert of alerts) {
						await undo`
							UPDATE care.new_patient_alerts SET checked_at = ${alert.checkedAt}::timestamptz
							WHERE id = ${alert.alertId}
						`;
					}
					await undo`
						DELETE FROM care.new_patient_alert_pages
						WHERE recipient_id = ${recipientId} AND sent_at = ${now}::timestamptz
					`;
				}),
		};
	}) as Promise<Taken<Parameters<typeof sendFound>[0]["groups"]> | null>;
}

/** Takes the offer to go on of one address: its alerts that end within two weeks, offered once. */
async function takeRenewal(
	db: Database,
	recipientId: string,
	nowMs: number,
): Promise<Taken<Parameters<typeof sendRenewal>[0]["alerts"]> | null> {
	const sql = db.$client;
	const now = iso(nowMs);
	return sql.begin(async (tx) => {
		const [recipient] = await tx<{ emailEnc: string; lastMessageAt: string | null }[]>`
			SELECT r.email_enc AS "emailEnc", r.last_message_at::text AS "lastMessageAt"
			FROM care.new_patient_alert_recipients r
			WHERE r.id = ${recipientId} AND ${mayWrite(sql, nowMs)}
			FOR UPDATE
		`;
		if (!recipient) return null;
		const alerts = await tx<AlertRow[]>`
			SELECT ${alertColumns(sql)}
			FROM care.new_patient_alerts a
			JOIN directory.places c ON c.id = a.place_id
			WHERE a.recipient_id = ${recipientId} AND ${inForce(sql, nowMs)} AND ${endsSoon(sql, nowMs)}
			ORDER BY a.confirmed_at, a.id
		`;
		if (alerts.length === 0) return null;
		const ids = alerts.map((alert) => alert.alertId);
		await tx`
			UPDATE care.new_patient_alerts SET renewal_sent_at = ${now}::timestamptz
			WHERE id = ANY (${ids}::uuid[])
		`;
		await tx`
			UPDATE care.new_patient_alert_recipients SET last_message_at = ${now}::timestamptz
			WHERE id = ${recipientId}
		`;
		return {
			recipientId,
			email: openAlertEmail(recipient.emailEnc, recipientId),
			locale: toLocale(alerts.at(-1)?.locale),
			content: alerts.map((alert) => ({
				...askedFor(alert),
				confirmedMs: Number(alert.confirmedMs),
			})),
			giveBack: () =>
				sql.begin(async (undo) => {
					await undo`
						UPDATE care.new_patient_alerts SET renewal_sent_at = NULL
						WHERE id = ANY (${ids}::uuid[]) AND renewal_sent_at = ${now}::timestamptz
					`;
					await undo`
						UPDATE care.new_patient_alert_recipients
						SET last_message_at = ${recipient.lastMessageAt}::timestamptz
						WHERE id = ${recipientId}
					`;
				}),
		};
	}) as Promise<Taken<Parameters<typeof sendRenewal>[0]["alerts"]> | null>;
}

/** An alert `a` that ends within two weeks and whose person was not offered to go on yet. */
const endsSoon = (sql: Sql, nowMs: number) => sql`(a.renewal_sent_at IS NULL
	AND a.confirmed_at <= ${iso(newPatientAlertRenewalSince(nowMs))}::timestamptz)`;

/**
 * Takes and sends the message of each address in turn. One that does not exist is erased; any other
 * failure gives the slot back, and several in a row end the run: the mail server is down.
 */
async function sendEach<T>(
	db: Database,
	recipientIds: readonly string[],
	take: (recipientId: string) => Promise<Taken<T> | null>,
	send: (taken: Taken<T>) => Promise<void>,
) {
	const outcome = { sent: 0, failed: 0, erased: 0 };
	let inARow = 0;
	for (const recipientId of recipientIds) {
		const taken = await take(recipientId);
		if (!taken) continue;
		try {
			await send(taken);
			outcome.sent += 1;
			inARow = 0;
		} catch (error) {
			if (error instanceof PermanentMailError) {
				await eraseRecipient(db, recipientId);
				outcome.erased += 1;
				continue;
			}
			// The summary only: an SMTP error quotes the address.
			console.error(`New patient alert failed: ${mailErrorSummary(error)}`);
			await taken.giveBack();
			outcome.failed += 1;
			inARow += 1;
			if (inARow >= ALERT_LIMITS.failuresPerRun) break;
		}
	}
	return outcome;
}

/**
 * The `new-patient-alerts` job, every tick: what time ends is erased whatever the flag says, then,
 * with the feature on, the statements that turned to "yes" are noted and the people who asked
 * nearby are told, one message a day each. The offer to go on comes first: it has a deadline.
 */
export async function runNewPatientAlerts(
	db: Database,
	nowMs: number,
	options: { transport?: MailTransport } = {},
) {
	const swept = await sweepNewPatientAlerts(db, nowMs);
	if (!newPatientAlertsEnabled()) return { ...swept, openings: 0, renewals: null, news: null };
	const sql = db.$client;
	const openings = await refreshOpenings(sql, nowMs);

	const ending = await sql<{ id: string }[]>`
		SELECT r.id FROM care.new_patient_alerts a
		JOIN care.new_patient_alert_recipients r ON r.id = a.recipient_id AND ${mayWrite(sql, nowMs)}
		WHERE ${inForce(sql, nowMs)} AND ${endsSoon(sql, nowMs)}
		GROUP BY r.id ORDER BY min(a.confirmed_at), r.id
		LIMIT ${ALERT_LIMITS.messagesPerRun}
	`;
	const renewals = await sendEach(
		db,
		ending.map((row) => row.id),
		(id) => takeRenewal(db, id, nowMs),
		({ content, ...to }) => sendRenewal({ ...to, alerts: content }, options.transport),
	);

	const concerned = await sql<{ id: string }[]>`
		SELECT r.id FROM ${newsOf(sql)}
		JOIN care.new_patient_alert_recipients r ON r.id = a.recipient_id AND ${mayWrite(sql, nowMs)}
		WHERE ${inForce(sql, nowMs)}
		GROUP BY r.id ORDER BY min(o.opened_at), r.id
		LIMIT ${ALERT_LIMITS.messagesPerRun}
	`;
	const news = await sendEach(
		db,
		concerned.map((row) => row.id),
		(id) => takeNews(db, id, nowMs),
		({ content, ...to }) => sendFound({ ...to, groups: content }, options.transport),
	);
	return { ...swept, openings, renewals, news };
}

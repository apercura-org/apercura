import {
	newPatientsDueSince,
	newPatientsShownSince,
	newPatientsShownUntil,
} from "@apercura/core/new-patients";
import { instantToLocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { civilDateText } from "~/lib/schedule-text";
import { cacheTags } from "../cache-tags";
import { mailErrorSummary } from "../mail/error-summary";
import { shownPlaces, stillShown } from "./read";
import { scheduleTimeZone } from "./time-zone";

/** What the owner is told before their statement goes: never what it says, only its dates. */
export type NewPatientsReminder = {
	to: string;
	name: string;
	locale: string | null;
	/** Civil days: the statement's date, and the one it goes on without a confirmation. */
	statedOn: string;
	shownUntil: string;
};

async function defaultSend({ to, name, locale, statedOn, shownUntil }: NewPatientsReminder) {
	const { sendNotice } = await import("../mail/notices");
	const { emailLocale } = await import("../mail/auth-emails");
	const { proUrl } = await import("../claims/notify");
	const language = emailLocale(locale);
	await sendNotice({
		to,
		locale,
		kind: "newPatientsReminder",
		values: {
			name,
			stated: civilDateText(statedOn, language),
			until: civilDateText(shownUntil, language),
		},
		// The editor and nothing more: a mail scanner that opens the link confirms nothing.
		actionUrl: `${proUrl("/pro/horaires", locale)}#new-patients`,
	});
}

/**
 * Tells each owner once, two weeks ahead, that what they said about new patients is about to go:
 * one email for a page, whatever the number of its places due. The slot is taken before sending
 * (`reminded_at`) and given back when sending fails, so the next run tries again.
 */
async function remindOwners(
	db: Database,
	nowMs: number,
	send: (reminder: NewPatientsReminder) => Promise<void>,
) {
	const sql = db.$client;
	const now = new Date(nowMs).toISOString();
	const due = new Date(newPatientsDueSince(nowMs)).toISOString();
	const pages = await sql<
		{
			practitionerId: number;
			country: string;
			siteIds: number[];
			confirmedMs: string;
			email: string;
			name: string;
			locale: string | null;
		}[]
	>`
		SELECT p.id AS "practitionerId", p.country, array_agg(DISTINCT n.site_id) AS "siteIds",
			floor(extract(epoch FROM min(n.confirmed_at)) * 1000)::bigint AS "confirmedMs",
			o.email, o.name, o.locale
		FROM ${shownPlaces(sql)}
		JOIN directory.practitioner_new_patients n ON n.practitioner_id = p.id AND n.site_id = s.id
		JOIN LATERAL (
			SELECT u.email, u.name, u.locale FROM directory.member m
			JOIN directory."user" u ON u.id = m.user_id AND u.email_verified
			WHERE m.organization_id = p.owner_org_id
				AND 'owner' = ANY (string_to_array(replace(m.role, ' ', ''), ','))
			ORDER BY m.created_at, m.id
			LIMIT 1
		) o ON true
		WHERE n.reminded_at IS NULL AND n.confirmed_at <= ${due}::timestamptz
			AND ${stillShown(sql, nowMs)}
		GROUP BY p.id, p.country, o.email, o.name, o.locale
		ORDER BY p.id
	`;
	const outcome = { reminded: 0, failed: 0 };
	for (const { practitionerId, siteIds, country, email, name, locale, ...page } of pages) {
		const taken = await sql`
			UPDATE directory.practitioner_new_patients SET reminded_at = ${now}::timestamptz
			WHERE practitioner_id = ${practitionerId} AND site_id = ANY (${siteIds}::integer[])
				AND reminded_at IS NULL AND confirmed_at <= ${due}::timestamptz
		`;
		// Confirmed meanwhile.
		if (taken.count === 0) continue;
		const confirmedMs = Number(page.confirmedMs);
		const zone = scheduleTimeZone(country, null);
		try {
			await send({
				to: email,
				name,
				locale,
				statedOn: instantToLocalDate(confirmedMs, zone).toString(),
				shownUntil: instantToLocalDate(newPatientsShownUntil(confirmedMs), zone).toString(),
			});
			outcome.reminded += 1;
		} catch (error) {
			console.error(`New patients reminder failed: ${mailErrorSummary(error)}`);
			await sql`
				UPDATE directory.practitioner_new_patients SET reminded_at = NULL
				WHERE practitioner_id = ${practitionerId} AND reminded_at = ${now}::timestamptz
			`;
			outcome.failed += 1;
		}
	}
	return outcome;
}

/**
 * Expires the cached pages that print a statement its owner did not confirm in time. Written on
 * the row (`lapsed_at`) only once the app took every tag, as the absences' phase: a second run
 * does nothing, and one that could not reach the app is made again by the next.
 */
async function withdrawLapsed(
	db: Database,
	nowMs: number,
	revalidate: (tags: readonly string[]) => Promise<number>,
) {
	const sql = db.$client;
	const since = new Date(newPatientsShownSince(nowMs)).toISOString();
	const rows = await sql<{ practitionerId: number }[]>`
		SELECT DISTINCT practitioner_id AS "practitionerId" FROM directory.practitioner_new_patients
		WHERE lapsed_at IS NULL AND confirmed_at <= ${since}::timestamptz
		ORDER BY 1
	`;
	const ids = rows.map((row) => row.practitionerId);
	if (ids.length === 0) return { lapsed: 0, revalidated: 0 };
	const revalidated = await revalidate(ids.map((id) => cacheTags.schedule(id)));
	if (revalidated < ids.length) return { lapsed: 0, revalidated };
	const { count } = await sql`
		UPDATE directory.practitioner_new_patients SET lapsed_at = ${new Date(nowMs).toISOString()}::timestamptz
		WHERE practitioner_id = ANY (${ids}::integer[]) AND lapsed_at IS NULL
			AND confirmed_at <= ${since}::timestamptz
	`;
	return { lapsed: count, revalidated };
}

/** The statements about new patients that time changes: the owners told, then the pages. */
export async function refreshNewPatients(
	db: Database,
	nowMs: number,
	options: {
		revalidate: (tags: readonly string[]) => Promise<number>;
		send?: (reminder: NewPatientsReminder) => Promise<void>;
	},
) {
	const reminders = await remindOwners(db, nowMs, options.send ?? defaultSend);
	const withdrawn = await withdrawLapsed(db, nowMs, options.revalidate);
	return { ...reminders, ...withdrawn };
}

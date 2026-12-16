import "server-only";
import type { LocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import type { locumProfiles } from "@apercura/db/schema";
import { sql } from "drizzle-orm";
import { civilDateText } from "~/lib/schedule-text";
import { proUrl, userContact } from "~/server/claims/notify";
import type { Transaction } from "~/server/db-executor";
import { emailLocale } from "~/server/mail/auth-emails";
import { mailErrorSummary } from "~/server/mail/error-summary";
import { sendNotice } from "~/server/mail/notices";
import { todayInParis, todaySql } from "./clock";
import { locumStanding } from "./eligibility";
import { engagementPath, notice, tellLocums, tellPractice } from "./notices";

/*
 * What is told about a student's licence: to them, and to both sides of a replacement it no longer
 * covers.
 */

export const LICENCE_PATH = "/pro/remplacements/licence";

/** One email about a licence. Throws when it cannot be sent. */
export async function sendLicenceNotice(
	db: Database,
	licence: { userId: string; expiresOn: LocalDate },
	kind: "licenceApproved" | "licenceRefused" | "licenceRevoked" | "licenceReminder",
	reason = "",
) {
	const contact = await userContact(db, licence.userId);
	if (!contact) return;
	await sendNotice({
		to: contact.email,
		locale: contact.locale,
		kind,
		values: {
			name: contact.name,
			until: civilDateText(licence.expiresOn, emailLocale(contact.locale)),
			reason,
		},
		actionUrl: proUrl(LICENCE_PATH, contact.locale),
	});
}

/** After a decision: a mail failure never undoes it, the person also reads it in their space. */
export async function tellDecision(...message: Parameters<typeof sendLicenceNotice>) {
	try {
		await sendLicenceNotice(...message);
	} catch (error) {
		console.error(`Licence email failed: ${mailErrorSummary(error)}`);
	}
}

/**
 * Tells both sides of each confirmed replacement that is not over and that the licence no longer
 * covers: all of them once it is revoked (`coversUntil` null), or those that end after its last
 * day. The replacement itself is left as it is. Nothing is said when the person still may replace
 * (they have claimed a page, or a renewal was approved meanwhile).
 */
export async function tellLicenceEnded(
	tx: Transaction,
	input: {
		profile: typeof locumProfiles.$inferSelect;
		licence: { id: string; coversUntil: LocalDate | null };
	},
	nowMs: number,
) {
	const { profile, licence } = input;
	const standing = await locumStanding(
		tx,
		profile.userId,
		todayInParis(nowMs),
		profile.practitionerId,
	);
	if (standing) return;
	const engagements = await tx.execute<{
		id: string;
		organization_id: string | null;
		starts_on: string;
		time_zone: string;
	}>(sql`
		select e.id, e.organization_id, e.starts_on::text, e.time_zone from locum.engagements e
		where e.profile_id = ${profile.id}::uuid and e.status = 'confirmed'
			and e.ends_on >= ${todaySql(sql.raw("e.time_zone"), nowMs)}
			${licence.coversUntil ? sql`and e.ends_on > ${licence.coversUntil}::date` : sql``}
		order by e.id
	`);
	for (const row of engagements) {
		const event = notice(
			"locum_licence_ended",
			{ startsOn: row.starts_on, timeZone: row.time_zone },
			{
				path: engagementPath(row.id),
				dedupeKey: `locum-engagement:${row.id}:licence:${licence.id}`,
			},
			nowMs,
		);
		await tellLocums(tx, [profile.id], event);
		if (row.organization_id) await tellPractice(tx, row.organization_id, event);
	}
}

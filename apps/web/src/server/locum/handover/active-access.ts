import { type SQL, sql } from "drizzle-orm";
import { bookingEnabled } from "~/server/booking/config";
import { at } from "~/server/booking/sql-time";
import type { Executor } from "~/server/db-executor";
import { locumEnabled } from "../config";
import { locumPerson } from "../eligibility";

/** A temporary access to the agenda of a replaced practitioner that is open now. */
export interface ActiveAccess {
	/** The engagements it was opened for, the one that ends last first. */
	engagementIds: [string, ...string[]];
	organizationId: string;
	practitionerId: number;
	replacedName: string;
	/** Of the replaced practice: the window starts and ends at its midnight. */
	timeZone: string;
	from: Date;
	/** Not included. */
	until: Date;
}

/**
 * Condition on aliases `f` (locum.profiles) and `e` (locum.engagements): the licence of a student
 * is approved and not past its last day, as the practice counts days. Always true for someone who
 * holds a page.
 */
export const licenceStands = (nowMs: number): SQL => sql`(
	f.via <> 'student_licence' or exists (
		select 1 from ${locumPerson}
		where lp.licence_until is null or (
			lp.licence_approved
			and lp.licence_until >= (${at(nowMs)} at time zone e.time_zone)::date
		)
	)
)`;

/**
 * Condition on aliases `a` (locum.agenda_access) and `e` (locum.engagements): the engagement still
 * stands between the practice and this very person, whose account is not frozen and whose licence,
 * for a student, still stands. Cancelling it or revoking the licence closes the access at once,
 * even for a row left behind.
 */
export const accessStands = (nowMs: number): SQL => sql`(
	e.id = a.engagement_id and e.organization_id = a.organization_id and e.status <> 'cancelled'
	and exists (
		select 1 from locum.profiles f join directory."user" u on u.id = f.user_id
		where f.id = e.profile_id and f.user_id = a.user_id and u.frozen_at is null
			and ${licenceStands(nowMs)}
	)
)`;

/**
 * The accesses of a person that are open at `nowMs`, in one practice or in all of them. Read by
 * the guard on every request: nothing here is remembered, and nothing is open while replacements
 * or the booking agenda are switched off. Two engagements in a row with the same practice, whose
 * margins overlap, read as one window.
 */
export async function activeAgendaAccess(
	db: Executor,
	input: { userId: string; organizationId?: string; nowMs: number },
): Promise<ActiveAccess[]> {
	if (!locumEnabled() || !bookingEnabled()) return [];
	const rows = await db.execute<{
		engagement_ids: [string, ...string[]];
		organization_id: string;
		practitioner_id: number;
		replaced_name: string;
		time_zone: string;
		starts_at: string;
		expires_at: string;
	}>(sql`
		select array_agg(a.engagement_id order by a.expires_at desc) as engagement_ids,
			a.organization_id, a.practitioner_id,
			(array_agg(e.replaced_name order by a.expires_at desc))[1] as replaced_name,
			(array_agg(e.time_zone order by a.expires_at desc))[1] as time_zone,
			min(a.starts_at) as starts_at, max(a.expires_at) as expires_at
		from locum.agenda_access a join locum.engagements e on ${accessStands(input.nowMs)}
		where a.user_id = ${input.userId}
			${input.organizationId === undefined ? sql`` : sql`and a.organization_id = ${input.organizationId}`}
			and a.starts_at <= ${at(input.nowMs)} and a.expires_at > ${at(input.nowMs)}
		group by a.organization_id, a.practitioner_id
		order by max(a.expires_at) desc, a.organization_id
	`);
	return [...rows].map((row) => ({
		engagementIds: row.engagement_ids,
		organizationId: row.organization_id,
		practitionerId: row.practitioner_id,
		replacedName: row.replaced_name,
		timeZone: row.time_zone,
		from: new Date(row.starts_at),
		until: new Date(row.expires_at),
	}));
}

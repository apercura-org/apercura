import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { type SQL, sql } from "drizzle-orm";
import type { AgendaScope } from "../../auth/access";
import { at } from "../../booking/sql-time";
import type { Executor } from "../../db-executor";
import { CALL_LIMITS } from "../../teleconsultation/config";
import { structureAgendasEnabled } from "./config";

/*
 * What the practitioner reads of the agenda a structure runs for them. They are not in its team:
 * they hold the narrow access of a replacement (`AgendaScope`), to their own agenda there and
 * nothing else of the structure.
 */

/** An agenda of the signed-in practitioner that a structure runs. */
export interface HostedAgenda {
	id: string;
	/** The structure's organization, which the agenda procedures are asked for. */
	organizationId: string;
	structureName: string;
	calendarId: string;
	/** Over, with patients still expected. */
	ending: boolean;
	scope: AgendaScope;
}

/** The last instant PostgreSQL and JavaScript both write in four digits: no end. */
const FOREVER = new Date("9999-12-31T00:00:00Z");

/**
 * Whether the consultation by video of an appointment is open: before its time or past its end, it
 * lasts until somebody ends it. The `video-calls` job ends one that was forgotten.
 */
export const callUnderWay = (appointmentId: SQL) => sql`exists (
	select 1 from care.video_consultations v
	where v.appointment_id = ${appointmentId} and v.room_name is not null and v.ended_at is null
)`;

/**
 * Condition on `care.appointments a`: not over yet. One held by video may begin late, as long as
 * its link is open, and is not over while its call is under way.
 */
export const stillExpected = (nowMs: number) => sql`(
	a.ends_at > ${at(nowMs)}
	or ${callUnderWay(sql`a.id`)}
	or (a.ends_at > ${at(nowMs - CALL_LIMITS.closesAfterMs)} and exists (
		select 1 from care.video_consultations v where v.appointment_id = a.id and v.ended_at is null))
)`;

/**
 * The hosted agendas of a person, in one structure or in all of them: those of the page their
 * practice owns while they are its owner. The practice's assistants are not concerned, since the
 * patients are the structure's. Read on every request, so that nothing stays open once the
 * agreement or the page is gone.
 *
 * Once it is ending, only what was still to come can be read, and until it is over the appointment
 * that was under way when it ended, its call included. The scope then opens at its start.
 */
export async function hostedAgendasOf(
	db: Executor,
	input: { userId: string; organizationId?: string; nowMs: number },
): Promise<HostedAgenda[]> {
	if (!structureAgendasEnabled()) return [];
	const rows = await db.execute<{
		id: string;
		organization_id: string;
		structure_name: string;
		calendar_id: string;
		practitioner_id: number;
		ended_at: string | null;
		readable_from: string | null;
	}>(sql`
		select h.id, h.organization_id, st.last_name as structure_name, h.calendar_id,
			h.practitioner_id, h.ended_at,
			least(h.ended_at, (
				select min(a.starts_at) from care.appointments a
				where a.calendar_id = h.calendar_id and a.kind = 'appointment'
					and a.status in ('pending', 'confirmed', 'no_show')
					and a.starts_at < h.ended_at
					and (a.ends_at > ${at(input.nowMs)} or ${callUnderWay(sql`a.id`)})
			)) as readable_from
		from care.structure_agendas h
		join directory.practitioners p on p.id = h.practitioner_id and p.claim_status = 'claimed'
		join directory.member m on m.organization_id = p.owner_org_id and m.role = 'owner'
		join directory.practitioners st on st.id = h.structure_id
		where m.user_id = ${input.userId} and h.status in ('accepted', 'ending')
			${input.organizationId === undefined ? sql`` : sql`and h.organization_id = ${input.organizationId}`}
		order by st.last_name, h.id
	`);
	return [...rows].map((row) => ({
		id: row.id,
		organizationId: row.organization_id,
		structureName: row.structure_name,
		calendarId: row.calendar_id,
		ending: row.ended_at !== null,
		scope: {
			practitionerId: row.practitioner_id,
			// Null while the agreement stands: it has no end to read from.
			from: row.readable_from === null ? new Date(0) : new Date(row.readable_from),
			until: FOREVER,
		},
	}));
}

/**
 * The practitioner behind a hosted agenda, who hears of its bookings like the structure's team:
 * the owner of their practice. Null for an ordinary agenda.
 */
export async function hostedPractitioner(
	db: Executor,
	calendarId: string,
): Promise<{
	userId: string;
	email: string;
	locale: string | null;
	practiceId: string;
	/** Since when the agreement is ending: what started before is no longer theirs to read. */
	endedAt: Date | null;
} | null> {
	const [row] = await db.execute<{
		user_id: string;
		email: string;
		locale: string | null;
		practice_id: string;
		ended_at: string | null;
	}>(sql`
		select u.id as user_id, u.email, u.locale, p.owner_org_id as practice_id, h.ended_at
		from care.structure_agendas h
		join directory.practitioners p on p.id = h.practitioner_id and p.claim_status = 'claimed'
		join directory.member m on m.organization_id = p.owner_org_id and m.role = 'owner'
		join directory."user" u on u.id = m.user_id and u.frozen_at is null
		where h.calendar_id = ${calendarId}::uuid
		limit 1
	`);
	return row
		? {
				userId: row.user_id,
				email: row.email,
				locale: row.locale,
				practiceId: row.practice_id,
				endedAt: row.ended_at === null ? null : new Date(row.ended_at),
			}
		: null;
}

/**
 * What an agenda is to the organization that holds it. Null: an ordinary one, of a practice. Held
 * by a structure, it follows the agreement with its practitioner: `accepted`; `ending`, so nothing
 * new; `over`, so only its past and the patients still expected.
 */
export async function hostingOf(
	db: Executor,
	calendar: { id: string; organizationId: string },
): Promise<"accepted" | "ending" | "over" | null> {
	const [row] = await db.execute<{ structure: boolean; status: string | null }>(sql`
		select
			exists (select 1 from directory.practitioners p
				where p.owner_org_id = ${calendar.organizationId}
					and p.id_scheme = ${FR_FINESS_SCHEME}) as structure,
			(select h.status from care.structure_agendas h
				where h.calendar_id = ${calendar.id}::uuid) as status
	`);
	if (row?.status === "accepted" || row?.status === "ending") return row.status;
	return row?.structure ? "over" : null;
}

/** The sites where a structure runs a practitioner's agenda, as long as the agreement stands. */
export async function hostedPlaces(db: Executor, practitionerId: number): Promise<number[]> {
	const rows = await db.execute<{ site_id: number }>(sql`
		select c.site_id from care.structure_agendas h
		join care.calendars c on c.id = h.calendar_id
		where h.practitioner_id = ${practitionerId} and h.status = 'accepted'
	`);
	return [...rows].map((row) => row.site_id);
}

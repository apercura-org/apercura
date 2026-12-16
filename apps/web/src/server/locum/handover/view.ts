import "server-only";
import type { Database } from "@apercura/db";
import { locumAgendaAccess, practitionerAbsences } from "@apercura/db/schema";
import { asc, eq, sql } from "drizzle-orm";
import { bookingEnabled } from "~/server/booking/config";
import { at } from "~/server/booking/sql-time";
import type { Executor } from "~/server/db-executor";
import { locumEnabled } from "../config";
import { accessStands, licenceStands } from "./active-access";
import { engagementDays, type HandoverRef, readEngagement } from "./engagement";
import { handoverSheet } from "./sheet";

/** Appointments listed at once: far more than six months of replacement hold. */
const MAX_APPOINTMENTS = 5_000;

/** The granted window, whether or not it is open yet; null once over. */
async function accessOf(db: Executor, engagementId: string, licenceEnded: boolean, nowMs: number) {
	const [row] = await db
		.select({
			marginDays: locumAgendaAccess.marginDays,
			from: locumAgendaAccess.startsAt,
			until: locumAgendaAccess.expiresAt,
		})
		.from(locumAgendaAccess)
		.where(eq(locumAgendaAccess.engagementId, engagementId));
	if (!row || row.until.getTime() <= nowMs) return null;
	return { ...row, open: !licenceEnded && row.from.getTime() <= nowMs };
}

/** Whether the locum is a student, and whether their licence no longer stands. */
async function studentOf(db: Executor, engagementId: string, nowMs: number) {
	const [row] = await db.execute<{ student: boolean; licence_ended: boolean }>(sql`
		select f.via = 'student_licence' as student, not ${licenceStands(nowMs)} as licence_ended
		from locum.engagements e join locum.profiles f on f.id = e.profile_id
		where e.id = ${engagementId}
	`);
	return { student: row?.student ?? false, licenceEnded: row?.licence_ended ?? false };
}

/** What both sides read of a handover. The sheet is the practice's until the engagement stands. */
export async function handover(db: Database, ref: HandoverRef) {
	const { party, nowMs } = ref;
	const engagement = await readEngagement(db, ref);
	const confirmed = engagement.status === "confirmed";
	const published = await db
		.select({
			startsOn: practitionerAbsences.startsOn,
			endsOn: practitionerAbsences.endsOn,
			blocksBooking: practitionerAbsences.blocksBooking,
		})
		.from(practitionerAbsences)
		.where(eq(practitionerAbsences.engagementId, engagement.id))
		.orderBy(asc(practitionerAbsences.startsOn));
	const days = await engagementDays(db, engagement.id);
	const { student, licenceEnded } = await studentOf(db, engagement.id, nowMs);
	return {
		id: engagement.id,
		side: party.side,
		status: engagement.status,
		locumName: engagement.locumName,
		replacedName: engagement.replacedName,
		startsOn: engagement.startsOn,
		endsOn: engagement.endsOn,
		timeZone: engagement.timeZone,
		nameConsent: engagement.nameConsentAt !== null,
		/** The absences printed with the locum's name; empty while the practice did not publish. */
		published,
		/** Whole days can be printed; half-days cannot. */
		wholeDays: days.filter((day) => day.part === "full").length,
		halfDays: days.filter((day) => day.part !== "full").length,
		student,
		/** A student's licence was revoked or is past its last day: the agenda is closed to them. */
		licenceEnded,
		access:
			engagement.status === "cancelled"
				? null
				: await accessOf(db, engagement.id, licenceEnded, nowMs),
		sheet: confirmed || party.side === "practice" ? await handoverSheet(db, engagement.id) : null,
	};
}
export type Handover = Awaited<ReturnType<typeof handover>>;

/** The accesses to a practice's agenda that are open or to come, for its owner's team page. */
export async function temporaryAccesses(db: Database, organizationId: string, nowMs: number) {
	if (!locumEnabled() || !bookingEnabled()) return [];
	const rows = await db.execute<{
		engagement_id: string;
		locum_name: string;
		time_zone: string;
		starts_at: string;
		expires_at: string;
	}>(sql`
		select a.engagement_id, e.locum_name, e.time_zone, a.starts_at, a.expires_at
		from locum.agenda_access a join locum.engagements e on ${accessStands(nowMs)}
		where a.organization_id = ${organizationId} and a.expires_at > ${at(nowMs)}
		order by a.starts_at, a.engagement_id
	`);
	return [...rows].map((row) => {
		const from = new Date(row.starts_at);
		return {
			engagementId: row.engagement_id,
			locumName: row.locum_name,
			timeZone: row.time_zone,
			from,
			until: new Date(row.expires_at),
			open: from.getTime() <= nowMs,
		};
	});
}

/** What only the practice needs: whether its page is online and whether it has an agenda to open. */
export async function handoverSetup(db: Database, organizationId: string) {
	const [row] = await db.execute<{ page_online: boolean; agenda: boolean }>(sql`
		select exists (
				select 1 from directory.practitioner_profiles pr
				where pr.practitioner_id = p.id and pr.published_at is not null
			) as page_online,
			exists (
				select 1 from care.calendars c
				where c.practitioner_id = p.id and c.organization_id = ${organizationId}
			) as agenda
		from directory.practitioners p where p.owner_org_id = ${organizationId}
		order by p.id limit 1
	`);
	return {
		pageOnline: row?.page_online ?? false,
		agenda: bookingEnabled() && (row?.agenda ?? false),
	};
}

/**
 * The appointments already taken on the engagement's days, half-days included: when and why,
 * never whose, so nothing is decrypted. The practice opens the agenda to decide about each.
 */
export async function replacedAppointments(
	db: Database,
	input: { organizationId: string; engagementId: string; nowMs: number },
) {
	const engagement = await readEngagement(db, {
		party: { side: "practice", organizationId: input.organizationId },
		engagementId: input.engagementId,
		nowMs: input.nowMs,
	});
	if (!bookingEnabled() || engagement.status !== "confirmed") return [];
	const rows = await db.execute<{
		id: string;
		calendar_id: string;
		day: string;
		time_zone: string;
		starts_at: string;
		type_name: string | null;
		status: "pending" | "confirmed";
	}>(sql`
		select ap.id, ap.calendar_id, d.date::text as day, c.time_zone, ap.starts_at, ap.type_name, ap.status
		from care.appointments ap
		join care.calendars c on c.id = ap.calendar_id
		join directory.practitioners p
			on p.id = ap.practitioner_id and p.owner_org_id = ${input.organizationId}
		join locum.engagement_days d on d.engagement_id = ${engagement.id}::uuid
			and d.date = (ap.starts_at at time zone c.time_zone)::date
		where ap.organization_id = ${input.organizationId} and ap.kind = 'appointment'
			and ap.starts_at >= ${at(input.nowMs)}
			and (ap.status = 'confirmed'
				or (ap.status = 'pending' and ap.expires_at > ${at(input.nowMs)}))
		order by ap.starts_at, ap.id
		limit ${MAX_APPOINTMENTS}
	`);
	return [...rows].map((row) => ({
		id: row.id,
		calendarId: row.calendar_id,
		day: row.day,
		timeZone: row.time_zone,
		startsAt: new Date(row.starts_at),
		typeName: row.type_name,
		status: row.status,
	}));
}

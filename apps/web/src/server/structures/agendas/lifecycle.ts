import type { Database } from "@apercura/db";
import { calendars, practitioners, structureAgendas } from "@apercura/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { practitionerLockKey } from "../../booking/locks";
import { at } from "../../booking/sql-time";
import type { Transaction } from "../../db-executor";
import { notify } from "../../notifications/notify";
import { stillExpected } from "./access";
import { STRUCTURE_AGENDA_DAYS } from "./config";
import {
	type HandOverActor,
	liftBlocks,
	moveUpcoming,
	stopCalendar,
	takeOverCalendar,
	upcomingCount,
} from "./hand-over";

/*
 * What becomes of the agendas a structure runs when one side goes. Never asks whether the feature
 * is on: an account or a page is closed with it off too.
 */

const OWNERS = { organization: ["update" as const] };
const RUNNING = ["accepted", "ending"];

/**
 * A practitioner's page is no longer its owner's: they deleted their account, or it was verified
 * for someone else. The agreement goes with them, so nobody reads the structure's agenda through
 * that page any more. The structure's patients keep their appointments: it stops taking others and
 * is told, to see them or to write to them.
 */
export async function endAgendasOfPractitioner(
	tx: Transaction,
	practitionerId: number,
	nowMs: number,
) {
	const [found] = await tx
		.select({ id: structureAgendas.id })
		.from(structureAgendas)
		.where(eq(structureAgendas.practitionerId, practitionerId))
		.limit(1);
	if (!found) return;
	await tx.execute(sql`select pg_advisory_xact_lock(${practitionerLockKey(practitionerId)})`);
	const ended = await tx
		.delete(structureAgendas)
		.where(eq(structureAgendas.practitionerId, practitionerId))
		.returning();
	const [page] = await tx
		.select({ firstName: practitioners.firstName, lastName: practitioners.lastName })
		.from(practitioners)
		.where(eq(practitioners.id, practitionerId));
	for (const agenda of ended) {
		if (!agenda.calendarId) continue;
		const calendar = { id: agenda.calendarId, organizationId: agenda.organizationId };
		const actor = "system:structure_agendas";
		await stopCalendar(tx, calendar, { actor, nowMs });
		await liftBlocks(tx, calendar, { actor, nowMs });
		await notify(tx, {
			to: { membersWho: OWNERS },
			organizationId: agenda.organizationId,
			kind: "structure_agenda_ended",
			params: { name: page ? `${page.firstName} ${page.lastName}`.trim() : "" },
			path: `/pro/structures/${agenda.organizationId}/agendas`,
			dedupeKey: `structure-agenda:${agenda.id}:gone`,
		});
	}
}

/**
 * A structure closes: what is still to come in the agendas it ran goes to each practitioner's own
 * practice, because their patients have an appointment with them. Only an agenda whose
 * practitioner has no practice left keeps its appointments, which the closure then cancels,
 * patients told. Called by `closeOrganization`, under the locks of every practitioner concerned.
 */
export async function returnHostedAgendas(
	tx: Transaction,
	input: { organizationId: string; actor: string; nowMs: number },
) {
	const rows = await tx
		.select({
			id: structureAgendas.id,
			structureId: structureAgendas.structureId,
			calendar: calendars,
			practiceId: practitioners.ownerOrgId,
		})
		.from(structureAgendas)
		.innerJoin(calendars, eq(calendars.id, structureAgendas.calendarId))
		.innerJoin(practitioners, eq(practitioners.id, structureAgendas.practitionerId))
		.where(
			and(
				eq(structureAgendas.organizationId, input.organizationId),
				inArray(structureAgendas.status, RUNNING),
				eq(practitioners.claimStatus, "claimed"),
				// Its key was made when the agreement was; a practice that is closing takes nothing.
				sql`exists (select 1 from care.organization_keys k
					where k.organization_id = ${practitioners.ownerOrgId})`,
				sql`not exists (select 1 from care.organization_closures x
					where x.organization_id = ${practitioners.ownerOrgId})`,
			),
		)
		.orderBy(asc(structureAgendas.practitionerId));
	const by: HandOverActor = { actor: input.actor, userId: input.actor.replace(/^user:/, "") };
	const returned: number[] = [];
	for (const { id, structureId, calendar, practiceId } of rows) {
		if (!practiceId) continue;
		await stopCalendar(tx, calendar, input);
		const target = await takeOverCalendar(tx, calendar, practiceId);
		const { nowMs } = input;
		const patients = await moveUpcoming(tx, { source: calendar, target, by, nowMs, closing: true });
		const [structure] = await tx
			.select({ name: practitioners.lastName })
			.from(practitioners)
			.where(eq(practitioners.id, structureId));
		await notify(tx, {
			to: { membersWho: OWNERS },
			organizationId: practiceId,
			kind: patients > 0 ? "structure_agenda_handed_over" : "structure_agenda_ended",
			params: { name: structure?.name ?? "" },
			path: patients > 0 ? "/pro/agenda" : "/pro/structures",
			dedupeKey: `structure-agenda:${id}:closed`,
		});
		returned.push(calendar.practitionerId);
	}
	await tx
		.delete(structureAgendas)
		.where(eq(structureAgendas.organizationId, input.organizationId));
	return returned;
}

/**
 * Once the last patient expected has come: the agreement that was ending is over, and the
 * practitioner no longer reads the structure's agenda. Requests left without an answer and
 * refusals old enough to be asked again go too.
 */
export async function purgeStructureAgendas(db: Pick<Database, "execute">, nowMs: number) {
	const deleted = await db.execute(sql`
		delete from care.structure_agendas h
		where (h.status in ('requested', 'declined')
				and coalesce(h.answered_at, h.requested_at)
					<= ${at(nowMs)} - make_interval(days => ${STRUCTURE_AGENDA_DAYS}::integer))
			or (h.status = 'ending' and not exists (
				select 1 from care.appointments a
				where a.calendar_id = h.calendar_id and a.kind = 'appointment'
					and a.status in ('pending', 'confirmed') and ${stillExpected(nowMs)}))
	`);
	return deleted.count ?? 0;
}

/**
 * Ends an agreement in the caller's transaction, under the practitioner's lock: the agenda stops,
 * then either what is still to come moves to `handOverTo`, or it stays and is honoured where it is.
 * Returns how many patients were handed over and how many are still expected.
 */
export async function finishAgenda(
	tx: Transaction,
	input: {
		agenda: typeof structureAgendas.$inferSelect;
		handOverTo: string | null;
		by: HandOverActor;
		nowMs: number;
	},
) {
	const { agenda, handOverTo, by, nowMs } = input;
	const [calendar] = agenda.calendarId
		? await tx.select().from(calendars).where(eq(calendars.id, agenda.calendarId)).limit(1)
		: [];
	// The database refuses a running agreement without one.
	if (!calendar) throw new Error("A running agreement has no calendar");
	await stopCalendar(tx, calendar, { actor: by.actor, nowMs });
	const handedOver = handOverTo
		? await moveUpcoming(tx, {
				source: calendar,
				target: await takeOverCalendar(tx, calendar, handOverTo),
				by,
				nowMs,
			})
		: 0;
	await liftBlocks(tx, calendar, { actor: by.actor, nowMs });
	const remaining = await upcomingCount(tx, calendar.id, nowMs);
	if (remaining === 0) {
		await tx.delete(structureAgendas).where(eq(structureAgendas.id, agenda.id));
	} else {
		await tx
			.update(structureAgendas)
			.set({ status: "ending", endedAt: agenda.endedAt ?? new Date(nowMs), nextFreeAt: null })
			.where(eq(structureAgendas.id, agenda.id));
	}
	return { handedOver, remaining };
}

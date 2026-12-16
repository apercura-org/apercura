import "server-only";
import { FR_FINESS_SCHEME, isFrStructureProfession } from "@apercura/core/taxonomy";
import { timeZoneForDepartment } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { calendars, practitioners, structureAgendas } from "@apercura/db/schema";
import { and, count, eq, sql } from "drizzle-orm";
import type { Locale } from "~/i18n/locales";
import { parsePractitionerRef } from "~/lib/practitioner-ref";
import { recordAudit } from "../../audit";
import { addPresets, presetsFor } from "../../booking/calendar-settings";
import { practitionerTransaction } from "../../booking/locks";
import { at } from "../../booking/sql-time";
import { findPractitionerByRef } from "../../claims/service";
import type { Executor, Transaction } from "../../db-executor";
import { notify } from "../../notifications/notify";
import { ensureOrganizationKey } from "../../phi";
import { STRUCTURE_COUNTRY } from "../config";
import { OWNERS, pageOf, StructureError } from "../links";
import { STRUCTURE_AGENDA_DAYS, STRUCTURE_AGENDA_LIMITS } from "./config";
import {
	calendarAt,
	type HandOverActor,
	moveUpcoming,
	stopCalendar,
	takeOverCalendar,
} from "./hand-over";
import { finishAgenda } from "./lifecycle";

/*
 * The agendas a structure runs for the practitioners who work there. One side asks, the other
 * accepts, either ends it. From the acceptance on, the practitioner's agenda at that place belongs
 * to the structure's organization: its team handles it, its key encrypts it, and the practitioner
 * reads it through `agendas/access.ts`. Their practice's own agenda elsewhere is untouched.
 */

export type AgendaSide = "structure" | "practitioner";

/** One side of an agreement: its organization and its page. */
export interface AgendaParty {
	side: AgendaSide;
	organizationId: string;
	pageId: number;
}

type AgendaRow = typeof structureAgendas.$inferSelect;

const ofParty = (party: AgendaParty) =>
	party.side === "structure"
		? and(
				eq(structureAgendas.organizationId, party.organizationId),
				eq(structureAgendas.structureId, party.pageId),
			)
		: eq(structureAgendas.practitionerId, party.pageId);

/** Where each side answers and reads the news. */
const structurePath = (organizationId: string) => `/pro/structures/${organizationId}/agendas`;
const PRACTICE_PATH = "/pro/structures";

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/** Patients still expected in an agenda, for the side that decides what becomes of them. */
const expectedIn = (calendarId: ReturnType<typeof sql>, nowMs: number) => sql<number>`(
	select count(*)::int from care.appointments a
	where a.calendar_id = ${calendarId} and a.kind = 'appointment'
		and a.status in ('pending', 'confirmed') and a.ends_at > ${at(nowMs)})`;

/** Every agenda of a structure, asked for, run or ending: its owner's list. */
export async function agendasOfStructure(
	db: Executor,
	input: { organizationId: string; structureId: number; nowMs: number },
) {
	return db
		.select({
			id: structureAgendas.id,
			status: structureAgendas.status,
			requestedBy: structureAgendas.requestedBy,
			requestedAt: structureAgendas.requestedAt,
			endedAt: structureAgendas.endedAt,
			calendarId: structureAgendas.calendarId,
			calendarStatus: calendars.status,
			upcoming: expectedIn(sql`${structureAgendas.calendarId}`, input.nowMs),
			slug: practitioners.slug,
			titleCode: practitioners.titleCode,
			civilityCode: practitioners.civilityCode,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			listingSlug: practitioners.listingSlug,
		})
		.from(structureAgendas)
		.innerJoin(practitioners, eq(practitioners.id, structureAgendas.practitionerId))
		.leftJoin(calendars, eq(calendars.id, structureAgendas.calendarId))
		.where(
			and(
				eq(structureAgendas.organizationId, input.organizationId),
				eq(structureAgendas.structureId, input.structureId),
			),
		)
		.orderBy(practitioners.lastName, practitioners.firstName, structureAgendas.id);
}

/** The structures a practitioner asked, was asked by, or leaves the agenda to. */
export async function agendasOfPractitioner(
	db: Executor,
	input: { organizationId: string; practitionerId: number; nowMs: number },
) {
	const rows = await db
		.select({
			id: structureAgendas.id,
			status: structureAgendas.status,
			requestedBy: structureAgendas.requestedBy,
			requestedAt: structureAgendas.requestedAt,
			endedAt: structureAgendas.endedAt,
			calendarStatus: calendars.status,
			upcoming: expectedIn(sql`${structureAgendas.calendarId}`, input.nowMs),
			structureId: structureAgendas.structureId,
			slug: practitioners.slug,
			name: practitioners.lastName,
			listingSlug: practitioners.listingSlug,
		})
		.from(structureAgendas)
		.innerJoin(practitioners, eq(practitioners.id, structureAgendas.structureId))
		.leftJoin(calendars, eq(calendars.id, structureAgendas.calendarId))
		.where(eq(structureAgendas.practitionerId, input.practitionerId))
		.orderBy(practitioners.lastName, structureAgendas.id);
	return Promise.all(
		rows.map(async ({ structureId, ...row }) => ({
			...row,
			/** Patients their own practice already expects at that place: to hand over, or to keep. */
			ownUpcoming:
				row.status === "requested" ? await ownUpcomingAt(db, { ...input, structureId }) : 0,
		})),
	);
}

/** The sites that are this establishment: those of its FINESS number and its page's own. */
const establishmentSites = (structureId: number) => sql`(
	select s.id from directory.sites s
	where s.removed_at is null and (
		s.finess_et = (select national_id from directory.practitioners where id = ${structureId})
		or s.id in (select a.site_id from directory.activities a
			where a.practitioner_id = ${structureId} and a.removed_at is null)))`;

async function ownUpcomingAt(
	db: Executor,
	input: { organizationId: string; practitionerId: number; structureId: number; nowMs: number },
) {
	const [row] = await db.execute<{ n: number }>(sql`
		select count(*)::int as n from care.appointments a
		join care.calendars c on c.id = a.calendar_id
		where c.organization_id = ${input.organizationId}
			and c.practitioner_id = ${input.practitionerId}
			and c.site_id in ${establishmentSites(input.structureId)}
			and a.kind = 'appointment' and a.status in ('pending', 'confirmed')
			and a.ends_at > ${at(input.nowMs)}
	`);
	return row?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Asking
// ---------------------------------------------------------------------------

/** The practitioner a structure asks, by RPPS number or page address: a claimed page only. */
export async function practitionerToHost(db: Executor, ref: string) {
	if (!parsePractitionerRef(ref)) throw new StructureError("NOT_FOUND");
	const page = await findPractitionerByRef(db, ref);
	if (page?.status !== "active" || page.idScheme !== "RPPS") {
		throw new StructureError("NOT_FOUND");
	}
	if (page.claimStatus !== "claimed" || !page.ownerOrgId) throw new StructureError("NOT_CLAIMED");
	return { pageId: page.id, organizationId: page.ownerOrgId };
}

/** The structure a practitioner asks, by FINESS number: one whose page is managed. */
export async function structureToAsk(db: Executor, finess: string) {
	const [page] = await db
		.select({
			id: practitioners.id,
			ownerOrgId: practitioners.ownerOrgId,
			claimStatus: practitioners.claimStatus,
			professionCode: practitioners.professionCode,
		})
		.from(practitioners)
		.where(
			and(
				eq(practitioners.country, STRUCTURE_COUNTRY),
				eq(practitioners.idScheme, FR_FINESS_SCHEME),
				eq(practitioners.nationalId, finess),
				eq(practitioners.status, "active"),
			),
		)
		.limit(1);
	if (!page || !isFrStructureProfession(page.professionCode)) throw new StructureError("NOT_FOUND");
	if (page.claimStatus !== "claimed" || !page.ownerOrgId) throw new StructureError("NOT_CLAIMED");
	return { pageId: page.id, organizationId: page.ownerOrgId };
}

/**
 * One side asks the other. Nothing changes until the answer. One row per pair: two requests at
 * once make one, and a refusal stands for `STRUCTURE_AGENDA_DAYS`, except for the side that
 * refused, which may change its mind.
 */
export async function requestAgenda(
	db: Database,
	input: {
		by: AgendaSide;
		structure: { organizationId: string; pageId: number };
		practitioner: { organizationId: string; pageId: number };
		/** The practitioner's word on their practice's own appointments there, when they ask. */
		handOver?: boolean;
		nowMs: number;
	},
) {
	const { by, structure, practitioner, nowMs } = input;
	return db.transaction(async (tx) => {
		const [total] = await tx
			.select({ n: count() })
			.from(structureAgendas)
			.where(eq(structureAgendas.organizationId, structure.organizationId));
		if ((total?.n ?? 0) >= STRUCTURE_AGENDA_LIMITS.agendas) throw new StructureError("TOO_MANY");
		const asked = {
			structureId: structure.pageId,
			requestedBy: by,
			handOver: by === "practitioner" && input.handOver === true,
			status: "requested",
			requestedAt: new Date(nowMs),
			answeredAt: null,
		};
		const [row] = await tx
			.insert(structureAgendas)
			.values({
				...asked,
				organizationId: structure.organizationId,
				practitionerId: practitioner.pageId,
			})
			.onConflictDoUpdate({
				target: [structureAgendas.organizationId, structureAgendas.practitionerId],
				set: asked,
				setWhere: sql`${structureAgendas.status} = 'declined' and (
					${structureAgendas.requestedBy} <> ${by}
					or ${structureAgendas.answeredAt} <= ${at(nowMs)} - make_interval(days => ${STRUCTURE_AGENDA_DAYS}::integer))`,
			})
			.returning({ id: structureAgendas.id });
		if (!row) {
			const [existing] = await tx
				.select({ status: structureAgendas.status })
				.from(structureAgendas)
				.where(
					and(
						eq(structureAgendas.organizationId, structure.organizationId),
						eq(structureAgendas.practitionerId, practitioner.pageId),
					),
				);
			throw new StructureError(
				existing?.status === "requested"
					? "ALREADY_INVITED"
					: existing?.status === "declined"
						? "DECLINED"
						: "ALREADY_LINKED",
			);
		}
		const asking = await pageOf(tx, by === "structure" ? structure.pageId : practitioner.pageId);
		await notify(tx, {
			to: { membersWho: OWNERS },
			organizationId: by === "structure" ? practitioner.organizationId : structure.organizationId,
			kind: "structure_agenda_requested",
			params: { name: asking.name },
			path: by === "structure" ? PRACTICE_PATH : structurePath(structure.organizationId),
			dedupeKey: `structure-agenda:${row.id}:requested:${nowMs}`,
		});
		return row;
	});
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

async function agendaOf(db: Executor, party: AgendaParty, agendaId: string): Promise<AgendaRow> {
	const [row] = await db
		.select()
		.from(structureAgendas)
		.where(and(eq(structureAgendas.id, agendaId), ofParty(party)))
		.limit(1);
	if (!row) throw new StructureError("NOT_FOUND");
	return row;
}

/** The same row, locked, once the practitioner's lock is held. */
async function lockAgenda(tx: Transaction, party: AgendaParty, agendaId: string) {
	const [row] = await tx
		.select()
		.from(structureAgendas)
		.where(and(eq(structureAgendas.id, agendaId), ofParty(party)))
		.for("update")
		.limit(1);
	if (!row) throw new StructureError("NOT_FOUND");
	return row;
}

/** The practice behind the practitioner's page now, or null when nobody holds it. */
async function practiceOf(db: Executor, practitionerId: number) {
	const [row] = await db
		.select({ organizationId: practitioners.ownerOrgId, claimStatus: practitioners.claimStatus })
		.from(practitioners)
		.where(eq(practitioners.id, practitionerId))
		.limit(1);
	return row?.claimStatus === "claimed" ? row.organizationId : null;
}

/** Tells the other side, where it reads its agendas. */
async function tell(
	tx: Transaction,
	agenda: AgendaRow,
	from: AgendaSide,
	kind:
		| "structure_agenda_accepted"
		| "structure_agenda_declined"
		| "structure_agenda_ended"
		| "structure_agenda_handed_over",
	nowMs: number,
) {
	const page = await pageOf(tx, from === "structure" ? agenda.structureId : agenda.practitionerId);
	const organizationId =
		from === "structure" ? await practiceOf(tx, agenda.practitionerId) : agenda.organizationId;
	if (!organizationId) return;
	await notify(tx, {
		to: { membersWho: OWNERS },
		organizationId,
		kind,
		params: { name: page.name },
		path:
			from === "practitioner"
				? structurePath(agenda.organizationId)
				: kind === "structure_agenda_handed_over"
					? "/pro/agenda"
					: PRACTICE_PATH,
		dedupeKey: `structure-agenda:${agenda.id}:${kind}:${nowMs}`,
	});
}

/**
 * The site an agenda is at, and its time zone: where the register says the practitioner works in
 * this establishment, else the establishment's own place.
 */
async function placeOf(tx: Transaction, agenda: AgendaRow) {
	const [row] = await tx.execute<{ site_id: number; department_code: string | null }>(sql`
		select s.id as site_id, pl.department_code
		from directory.activities a
		join directory.sites s on s.id = a.site_id
		left join directory.places pl on pl.id = s.place_id
		where a.practitioner_id in (${agenda.practitionerId}, ${agenda.structureId})
			and a.removed_at is null and s.id in ${establishmentSites(agenda.structureId)}
		order by (a.practitioner_id = ${agenda.practitionerId}) desc, a.is_primary desc, a.id
		limit 1
	`);
	if (!row) throw new StructureError("NO_PLACE");
	try {
		return { siteId: row.site_id, timeZone: timeZoneForDepartment(row.department_code ?? "") };
	} catch {
		throw new StructureError("NO_PLACE");
	}
}

/** The practice's own calendars in this establishment, the one in use first. */
async function ownCalendarsAt(tx: Transaction, agenda: AgendaRow, practiceId: string) {
	return tx
		.select()
		.from(calendars)
		.where(
			and(
				eq(calendars.organizationId, practiceId),
				eq(calendars.practitionerId, agenda.practitionerId),
				sql`${calendars.siteId} in ${establishmentSites(agenda.structureId)}`,
			),
		)
		.orderBy(sql`${calendars.status} = 'open' desc`, calendars.createdAt);
}

export interface AnswerInput {
	party: AgendaParty;
	agendaId: string;
	accept: boolean;
	/** The practitioner's word on their practice's own appointments there (see `hand_over`). */
	handOver: boolean;
	by: HandOverActor;
	locale: Locale;
	nowMs: number;
	headers?: Headers;
}

/**
 * The other side's answer. Accepting gives the structure its calendar for this practitioner,
 * online booking off until its team has looked at it: the one it had already, a copy of the
 * practice's agenda at that place, or a new one with the usual reasons of the specialty. The
 * practice's own agenda there stops taking bookings; its appointments stay where they are and are
 * honoured, unless the practitioner chose to hand them over.
 */
export async function answerAgenda(db: Database, input: AnswerInput) {
	const { party, by, nowMs } = input;
	const asked = await agendaOf(db, party, input.agendaId);
	if (asked.status !== "requested" || asked.requestedBy === party.side) {
		throw new StructureError("NOT_FOUND");
	}
	const answered = { structureId: asked.structureId, practitionerId: asked.practitionerId };
	if (!input.accept) {
		await db.transaction(async (tx) => {
			const [declined] = await tx
				.update(structureAgendas)
				.set({ status: "declined", answeredAt: new Date(nowMs) })
				.where(and(eq(structureAgendas.id, asked.id), eq(structureAgendas.status, "requested")))
				.returning();
			if (!declined) throw new StructureError("NOT_FOUND");
			await tell(tx, declined, party.side, "structure_agenda_declined", nowMs);
		});
		return answered;
	}
	const practiceId = await practiceOf(db, asked.practitionerId);
	if (!practiceId) throw new StructureError("NOT_CLAIMED");
	// Both keys before the transaction, which may encrypt under either. The practice's is there for
	// good: a structure that closes hands its agendas back without asking anyone.
	await ensureOrganizationKey(db, asked.organizationId);
	await ensureOrganizationKey(db, practiceId);
	const presets = (await presetsFor(db, practiceId, asked.practitionerId, input.locale)).filter(
		(preset) => preset.location !== "home",
	);

	await practitionerTransaction(db, asked.practitionerId, async (tx) => {
		const agenda = await lockAgenda(tx, party, asked.id);
		if (agenda.status !== "requested" || agenda.requestedBy === party.side) {
			throw new StructureError("NOT_FOUND");
		}
		// The page may have changed hands since the keys were made.
		if ((await practiceOf(tx, agenda.practitionerId)) !== practiceId) {
			throw new StructureError("NOT_CLAIMED");
		}
		const structure = await pageOf(tx, agenda.structureId);
		if (structure.ownerOrgId !== agenda.organizationId) throw new StructureError("NOT_FOUND");

		const own = await ownCalendarsAt(tx, agenda, practiceId);
		for (const calendar of own) await stopCalendar(tx, calendar, { actor: by.actor, nowMs });
		const [model] = own;
		const hosted = model
			? await takeOverCalendar(tx, model, agenda.organizationId)
			: await newCalendar(tx, agenda, presets);
		const handOver = agenda.requestedBy === "practitioner" ? agenda.handOver : input.handOver;
		const [accepted] = await tx
			.update(structureAgendas)
			.set({ status: "accepted", answeredAt: new Date(nowMs), calendarId: hosted.id, handOver })
			.where(eq(structureAgendas.id, agenda.id))
			.returning();
		// Once the agreement stands: the alerts of what moves find the practitioner through it.
		if (handOver) {
			for (const source of own) await moveUpcoming(tx, { source, target: hosted, by, nowMs });
		}
		await tell(tx, accepted ?? agenda, party.side, "structure_agenda_accepted", nowMs);
		await recordAudit(tx, {
			actor: by.userId,
			action: "structure_agenda.accept",
			subjectType: "organization",
			subjectId: agenda.organizationId,
			headers: input.headers,
		});
	});
	return answered;
}

/** A calendar of the structure with nothing to copy: the one it had, or a new one. */
async function newCalendar(
	tx: Transaction,
	agenda: AgendaRow,
	presets: Awaited<ReturnType<typeof presetsFor>>,
) {
	const { siteId, timeZone } = await placeOf(tx, agenda);
	const place = {
		organizationId: agenda.organizationId,
		practitionerId: agenda.practitionerId,
		siteId,
	};
	const existing = await calendarAt(tx, place);
	if (existing) return existing;
	const [calendar] = await tx
		.insert(calendars)
		.values({ ...place, timeZone })
		.returning();
	if (!calendar) throw new StructureError("NO_PLACE");
	await addPresets(tx, calendar, presets, []);
	return calendar;
}

// ---------------------------------------------------------------------------
// Ending
// ---------------------------------------------------------------------------

/**
 * One side ends it: withdraws its request, or stops an agenda that runs. The structure says what
 * becomes of the patients still expected: it keeps and honours them (the agreement is `ending`
 * until the last one, then gone), or hands them over to the practitioner's practice. A practitioner
 * who leaves decides nothing about the structure's patients: they stay, and the structure may hand
 * them over later. Nothing is ever cancelled here.
 */
export async function endAgenda(
	db: Database,
	input: {
		party: AgendaParty;
		agendaId: string;
		handOver: boolean;
		by: HandOverActor;
		nowMs: number;
		headers?: Headers;
	},
) {
	const { party, by, nowMs } = input;
	const current = await agendaOf(db, party, input.agendaId);
	const pages = { structureId: current.structureId, practitionerId: current.practitionerId };
	if (current.status === "requested") {
		const [withdrawn] = await db
			.delete(structureAgendas)
			.where(
				and(
					eq(structureAgendas.id, current.id),
					eq(structureAgendas.status, "requested"),
					eq(structureAgendas.requestedBy, party.side),
				),
			)
			.returning({ id: structureAgendas.id });
		if (!withdrawn) throw new StructureError("NOT_FOUND");
		return { ...pages, handedOver: 0, remaining: 0 };
	}
	const handOver = party.side === "structure" && input.handOver;
	const practiceId = handOver ? await practiceOf(db, current.practitionerId) : null;
	if (handOver && !practiceId) throw new StructureError("NOT_CLAIMED");
	if (practiceId) await ensureOrganizationKey(db, practiceId);

	const outcome = await practitionerTransaction(db, current.practitionerId, async (tx) => {
		const agenda = await lockAgenda(tx, party, current.id);
		// Already ending: only handing over is left to decide.
		if (agenda.status !== "accepted" && !(agenda.status === "ending" && handOver)) {
			throw new StructureError("NOT_FOUND");
		}
		if (practiceId && (await practiceOf(tx, agenda.practitionerId)) !== practiceId) {
			throw new StructureError("NOT_CLAIMED");
		}
		const result = await finishAgenda(tx, { agenda, handOverTo: practiceId, by, nowMs });
		await tell(
			tx,
			agenda,
			party.side,
			result.handedOver > 0 ? "structure_agenda_handed_over" : "structure_agenda_ended",
			nowMs,
		);
		await recordAudit(tx, {
			actor: by.userId,
			action: "structure_agenda.end",
			subjectType: "organization",
			subjectId: agenda.organizationId,
			headers: input.headers,
		});
		return result;
	});
	return { ...pages, ...outcome };
}

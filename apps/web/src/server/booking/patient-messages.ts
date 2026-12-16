import { randomUUID } from "node:crypto";
import {
	type AppointmentStatus,
	effectiveStatus,
	messageThreadState,
	patientMessageText,
} from "@apercura/core/booking";
import {
	appointmentMessages,
	appointments,
	calendars,
	messageThreads,
	notifications,
	practitioners,
	user,
} from "@apercura/db/schema";
import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { emergencyNumbersOf } from "~/lib/emergency-numbers";
import type { Executor, Transaction } from "~/server/db-executor";
import { markPathReadInPractice } from "~/server/notifications/inbox";
import { notify } from "~/server/notifications/notify";
import {
	type AuditContext,
	ensureOrganizationKey,
	readAppointmentPatients,
	readMessages,
	sealMessageText,
} from "~/server/phi";
import { hostedPractitioner } from "~/server/structures/agendas/access";
import type { StaffContext } from "./agenda";
import { BOOKING_LIMITS, patientMessagesEnabled, runnable } from "./config";
import { BookingError } from "./errors";
import { enqueueOutbox } from "./outbox";
import { drainLater } from "./outbox-worker";
import { type BookingRuntime, limit } from "./runtime";
import { type AppointmentRow, lifecycleEntry } from "./transitions";

/*
 * Messages between a practice and the patient of one appointment (docs/patient-messages.md). The
 * patient comes from the signed link of their appointment (`manage.ts`), the practice from its
 * agenda, with the same rights as on the appointment itself. Nothing here answers, sorts or
 * interprets a message.
 *
 * An address the practice typed and nobody confirmed has no thread: its owner may be a stranger.
 *
 * Locks: the appointment (shared, so that its erasure waits or is seen), then its thread, then the
 * accounts to tell. Writing and closing both take the thread, so nothing is added to a closed one.
 */

type Side = "patient" | "practice";

/** The thread's page in the practitioner space, without locale prefix. */
const threadPath = (appointmentId: string) => `/pro/messages-patients/${appointmentId}`;

const statusOf = (row: AppointmentRow, nowMs: number): AppointmentStatus =>
	effectiveStatus(lifecycleEntry(row), nowMs);

/** The thread of an appointment as `side` finds it now, whether or not anything was written. */
async function threadOf(db: Executor, row: AppointmentRow, side: Side, nowMs: number) {
	const [found] = await db
		.select({
			timeZone: calendars.timeZone,
			country: practitioners.country,
			// A practice being closed has nobody left to read, nor a structure while they are off.
			patientsMayWrite: sql<boolean>`${calendars.patientMessagesEnabled} and not exists (
				select 1 from care.organization_closures x where x.organization_id = ${row.organizationId}
			) and ${runnable() ?? sql`true`}`,
			lastNumber: messageThreads.lastNumber,
			practiceReadUpTo: messageThreads.practiceReadUpTo,
			patientReadUpTo: messageThreads.patientReadUpTo,
			closedAt: messageThreads.closedAt,
		})
		.from(calendars)
		.innerJoin(practitioners, eq(practitioners.id, calendars.practitionerId))
		.leftJoin(messageThreads, eq(messageThreads.appointmentId, row.id))
		.where(eq(calendars.id, row.calendarId));
	if (!found) throw new BookingError("NOT_FOUND");
	const lastNumber = found.lastNumber ?? 0;
	return {
		timeZone: found.timeZone,
		country: found.country,
		patientsMayWrite: found.patientsMayWrite,
		lastNumber,
		practiceReadUpTo: found.practiceReadUpTo ?? 0,
		patientReadUpTo: found.patientReadUpTo ?? 0,
		closed: found.closedAt !== null,
		state: messageThreadState({
			side,
			status: statusOf(row, nowMs),
			endsAtMs: row.endsAt.getTime(),
			closed: found.closedAt !== null,
			patientsMayWrite: found.patientsMayWrite,
			messages: lastNumber,
			nowMs,
		}),
	};
}

/** Locks the thread of an appointment, created if need be, and reads both as they now are. */
async function lockThread(tx: Transaction, appointmentId: string, side: Side, nowMs: number) {
	const [row] = await tx
		.select()
		.from(appointments)
		.where(and(eq(appointments.id, appointmentId), isNull(appointments.purgedAt)))
		.for("share");
	if (!row) throw new BookingError("NOT_FOUND");
	await tx
		.insert(messageThreads)
		.values({ appointmentId, organizationId: row.organizationId })
		.onConflictDoNothing();
	await tx
		.select({ id: messageThreads.appointmentId })
		.from(messageThreads)
		.where(eq(messageThreads.appointmentId, appointmentId))
		.for("update");
	return { row, thread: await threadOf(tx, row, side, nowMs) };
}

/**
 * Tells who runs the appointment's agenda that its patient wrote: once until somebody reads the
 * thread. For an agenda a structure runs, the practitioner too, while the appointment is theirs
 * to read.
 */
async function tellOfMessages(
	tx: Transaction,
	row: AppointmentRow,
	thread: { timeZone: string; practiceReadUpTo: number },
) {
	const news = {
		kind: "patient_message" as const,
		params: { startsAt: row.startsAt.getTime(), timeZone: thread.timeZone },
		path: threadPath(row.id),
		dedupeKey: `patient-message:${row.id}:${thread.practiceReadUpTo}`,
	};
	await notify(tx, {
		...news,
		to: { membersWho: { agenda: ["write"] } },
		organizationId: row.organizationId,
	});
	const hosted = await hostedPractitioner(tx, row.calendarId);
	if (hosted && (hosted.endedAt === null || row.startsAt >= hosted.endedAt)) {
		await notify(tx, { ...news, to: [hosted.userId], organizationId: hosted.practiceId });
	}
}

/** Settles the alerts of a thread for everyone told of it: its members share one mark. */
async function settleAlerts(tx: Transaction, row: AppointmentRow) {
	const hosted = await hostedPractitioner(tx, row.calendarId);
	for (const organizationId of [row.organizationId, ...(hosted ? [hosted.practiceId] : [])]) {
		await markPathReadInPractice(tx, organizationId, threadPath(row.id));
	}
}

/**
 * Threads that went with their appointments to another organization: the alerts of the former one
 * go, since it can no longer open them, and the one that receives them is told of what nobody has
 * read yet.
 */
export async function followThreads(
	tx: Transaction,
	fromOrganizationId: string,
	appointmentIds: readonly string[],
) {
	if (appointmentIds.length === 0) return;
	await tx
		.delete(notifications)
		.where(
			and(
				eq(notifications.organizationId, fromOrganizationId),
				inArray(notifications.path, appointmentIds.map(threadPath)),
			),
		);
	const unread = await tx
		.select({
			row: appointments,
			timeZone: calendars.timeZone,
			practiceReadUpTo: messageThreads.practiceReadUpTo,
		})
		.from(messageThreads)
		.innerJoin(appointments, eq(appointments.id, messageThreads.appointmentId))
		.innerJoin(calendars, eq(calendars.id, appointments.calendarId))
		.where(
			and(
				inArray(messageThreads.appointmentId, [...appointmentIds]),
				gt(messageThreads.lastNumber, messageThreads.practiceReadUpTo),
			),
		);
	for (const { row, ...thread } of patientMessagesEnabled() ? unread : []) {
		await tellOfMessages(tx, row, thread);
	}
}

/**
 * Adds a message and tells the other side, unless it was already told of one it has not read: the
 * alert's key is how far it had read, which does not move until it opens the thread.
 */
async function addMessage(
	rt: BookingRuntime,
	appointment: { id: string; organizationId: string },
	from: { side: "patient" } | { side: "practice"; userId: string },
	value: string,
) {
	const text = patientMessageText(value);
	if (text === null) throw new BookingError("INVALID_INPUT");
	const { id: appointmentId } = appointment;
	const nowMs = rt.nowMs();
	await ensureOrganizationKey(rt.db, appointment.organizationId);
	const emails = await rt.db.transaction(async (tx) => {
		const { row, thread } = await lockThread(tx, appointmentId, from.side, nowMs);
		// Handed over to another organization in the meantime, which made sure of its key: the
		// patient writes to that one, and the former practice no longer writes.
		const { organizationId } = row;
		if (from.side === "practice" && organizationId !== appointment.organizationId) {
			throw new BookingError("NOT_FOUND");
		}
		if (thread.state !== "open") throw new BookingError("MESSAGES_CLOSED");
		const id = randomUUID();
		const number = thread.lastNumber + 1;
		const createdAt = new Date(nowMs);
		await tx.insert(appointmentMessages).values({
			id,
			appointmentId,
			organizationId,
			number,
			side: from.side,
			authorUserId: from.side === "practice" ? from.userId : null,
			textEnc: await sealMessageText(tx, organizationId, id, text),
			createdAt,
		});
		await tx
			.update(messageThreads)
			.set({
				lastNumber: number,
				lastMessageAt: createdAt,
				// Who writes is shown the whole thread in return.
				...(from.side === "practice" ? { practiceReadUpTo: number } : { patientReadUpTo: number }),
			})
			.where(eq(messageThreads.appointmentId, appointmentId));
		if (from.side === "practice") {
			// Writing is having read, for the practice's own alerts too.
			await settleAlerts(tx, row);
			return enqueueOutbox(tx, [
				{
					organizationId,
					kind: "message_from_practice",
					appointmentId,
					revision: null,
					expectedStatuses: [],
					dedupeKey: `message_from_practice:${appointmentId}:${thread.patientReadUpTo}`,
				},
			]);
		}
		await tellOfMessages(tx, row, thread);
		return [];
	});
	drainLater(rt, emails);
}

// ---------------------------------------------------------------------------
// The patient, from the page that manages the appointment
// ---------------------------------------------------------------------------

/**
 * What the patient sees of the thread, marked as read. Null where there is nothing to read nor to
 * write. The practice is never detailed: which of its members wrote is its own business.
 */
export async function patientThread(rt: BookingRuntime, row: AppointmentRow) {
	if (!patientMessagesEnabled() || row.emailVerifiedAt === null) return null;
	const thread = await threadOf(rt.db, row, "patient", rt.nowMs());
	if (thread.lastNumber === 0 && thread.state !== "open") return null;
	const messages = await readMessages(
		rt.db,
		{
			organizationId: row.organizationId,
			actor: "patient",
			purpose: "manage",
			requestId: rt.requestId,
			ipHash: rt.ipHash,
		},
		{ appointmentId: row.id },
	);
	const upTo = messages.at(-1)?.number ?? 0;
	if (upTo > thread.patientReadUpTo) {
		await rt.db
			.update(messageThreads)
			.set({ patientReadUpTo: upTo })
			.where(
				and(eq(messageThreads.appointmentId, row.id), lt(messageThreads.patientReadUpTo, upTo)),
			);
	}
	return {
		state: thread.state,
		/** Said before the field, always: this is no way to ask for urgent help. */
		emergencyNumbers: emergencyNumbersOf(thread.country),
		messages: messages.map(({ number, side, text, createdAt }) => ({
			number,
			side,
			text,
			at: createdAt,
		})),
	};
}

/** Adds the patient's message: ten an hour per address and practice, whatever the appointment. */
export async function addPatientMessage(rt: BookingRuntime, row: AppointmentRow, text: string) {
	if (!patientMessagesEnabled()) throw new BookingError("NOT_FOUND");
	if (row.emailVerifiedAt === null) throw new BookingError("MESSAGES_CLOSED");
	await limit(
		rt,
		`patient-message:${row.organizationId}:${row.emailBidx ?? row.id}`,
		BOOKING_LIMITS.messagesPerPatient,
	);
	await addMessage(rt, row, { side: "patient" }, text);
}

// ---------------------------------------------------------------------------
// The practice, from its agenda
// ---------------------------------------------------------------------------

const staffAudit = (rt: BookingRuntime, staff: StaffContext, purpose: string): AuditContext => ({
	organizationId: staff.organizationId,
	actor: `user:${staff.userId}`,
	userId: staff.userId,
	purpose,
	requestId: rt.requestId,
	ipHash: rt.ipHash,
});

/** The appointments whose thread the caller may open: those of their agenda, as in the agenda. */
const staffReach = ({ organizationId, scope }: StaffContext) =>
	and(
		eq(appointments.organizationId, organizationId),
		eq(appointments.kind, "appointment"),
		isNull(appointments.purgedAt),
		isNotNull(appointments.emailVerifiedAt),
		scope
			? and(
					eq(appointments.practitionerId, scope.practitionerId),
					gte(appointments.startsAt, scope.from),
					lt(appointments.startsAt, scope.until),
				)
			: undefined,
	);

async function staffAppointment(rt: BookingRuntime, staff: StaffContext, appointmentId: string) {
	const [row] = patientMessagesEnabled()
		? await rt.db
				.select()
				.from(appointments)
				.where(and(eq(appointments.id, appointmentId), staffReach(staff)))
		: [];
	if (!row) throw new BookingError("NOT_FOUND");
	return row;
}

/**
 * Which of these organizations, all the caller's, has the appointment: its thread opens from one
 * address, whoever runs the agenda. Opens nothing by itself: `practiceThread` checks the rights.
 */
export async function threadOrganization(
	db: Executor,
	appointmentId: string,
	organizationIds: readonly string[],
): Promise<string | null> {
	if (organizationIds.length === 0) return null;
	const [row] = await db
		.select({ organizationId: appointments.organizationId })
		.from(appointments)
		.where(
			and(
				eq(appointments.id, appointmentId),
				inArray(appointments.organizationId, [...organizationIds]),
			),
		);
	return row?.organizationId ?? null;
}

/** `agenda.messages.get`: the thread of an appointment, oldest message first. */
export async function practiceThread(
	rt: BookingRuntime,
	staff: StaffContext,
	appointmentId: string,
) {
	const row = await staffAppointment(rt, staff, appointmentId);
	const thread = await threadOf(rt.db, row, "practice", rt.nowMs());
	const audit = staffAudit(rt, staff, "messages");
	const patient = (
		await readAppointmentPatients(rt.db, audit, [row.id], ["firstName", "lastName"])
	).get(row.id);
	const messages = await readMessages(rt.db, audit, { appointmentId: row.id });
	const authors = [...new Set(messages.flatMap(({ authorUserId }) => authorUserId ?? []))];
	const members =
		authors.length > 0
			? await rt.db
					.select({ id: user.id, name: user.name })
					.from(user)
					.where(inArray(user.id, authors))
			: [];
	const names = new Map(members.map((member) => [member.id, member.name]));
	return {
		appointmentId: row.id,
		startsAt: row.startsAt,
		timeZone: thread.timeZone,
		patient: { firstName: patient?.firstName ?? null, lastName: patient?.lastName ?? null },
		state: thread.state,
		/** Off: the patient reads the practice's messages and cannot answer them. */
		patientsMayWrite: thread.patientsMayWrite,
		readUpTo: thread.practiceReadUpTo,
		messages: messages.map(({ number, side, authorUserId, text, createdAt }) => ({
			number,
			side,
			/** The member who wrote for the practice; null once their account is gone. */
			author: authorUserId ? (names.get(authorUserId) ?? null) : null,
			text,
			at: createdAt,
		})),
	};
}

/** `agenda.messages.send`. */
export async function sendPracticeMessage(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string; text: string },
) {
	const row = await staffAppointment(rt, staff, input.appointmentId);
	await addMessage(rt, row, { side: "practice", userId: staff.userId }, input.text);
	return { sent: true };
}

/** `agenda.messages.setClosed`: nobody writes in a closed thread, until the practice reopens it. */
export async function setThreadClosed(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string; closed: boolean },
) {
	const { id } = await staffAppointment(rt, staff, input.appointmentId);
	const nowMs = rt.nowMs();
	await rt.db.transaction(async (tx) => {
		const { thread } = await lockThread(tx, id, "practice", nowMs);
		if (thread.state === "over") throw new BookingError("MESSAGES_CLOSED");
		if (thread.closed === input.closed) return;
		await tx
			.update(messageThreads)
			.set({ closedAt: input.closed ? new Date(nowMs) : null })
			.where(eq(messageThreads.appointmentId, id));
	});
	return { closed: input.closed };
}

/**
 * `agenda.messages.read`: remembers how far the practice has read; it never goes back. Its alerts
 * are settled for every member once nothing is left to read, so that no e-mail follows.
 */
export async function markThreadRead(
	rt: BookingRuntime,
	staff: StaffContext,
	input: { appointmentId: string; upTo: number },
) {
	const row = await staffAppointment(rt, staff, input.appointmentId);
	const { id } = row;
	await rt.db.transaction(async (tx) => {
		const [thread] = await tx
			.select()
			.from(messageThreads)
			.where(eq(messageThreads.appointmentId, id))
			.for("update");
		if (!thread) return;
		const upTo = Math.min(Math.max(input.upTo, thread.practiceReadUpTo), thread.lastNumber);
		if (upTo > thread.practiceReadUpTo) {
			await tx
				.update(messageThreads)
				.set({ practiceReadUpTo: upTo })
				.where(eq(messageThreads.appointmentId, id));
		}
		if (upTo === thread.lastNumber) {
			await settleAlerts(tx, row);
		}
	});
	return { read: true };
}

/** `agenda.messages.unread`: the threads holding something the practice has not read. */
export async function unreadThreads(rt: BookingRuntime, staff: StaffContext) {
	if (!patientMessagesEnabled()) return { threads: 0 };
	const [row] = await rt.db
		.select({ threads: count() })
		.from(messageThreads)
		.innerJoin(appointments, eq(appointments.id, messageThreads.appointmentId))
		.where(
			and(
				eq(messageThreads.organizationId, staff.organizationId),
				gt(messageThreads.lastNumber, messageThreads.practiceReadUpTo),
				staffReach(staff),
			),
		);
	return { threads: row?.threads ?? 0 };
}

/** `agenda.messages.list`: the threads something was written in, latest first, never their text. */
export async function listThreads(
	rt: BookingRuntime,
	staff: StaffContext,
	cursor: { at: string; id: string } | null,
) {
	if (!patientMessagesEnabled()) throw new BookingError("NOT_FOUND");
	const rows = await rt.db
		.select({
			id: messageThreads.appointmentId,
			startsAt: appointments.startsAt,
			timeZone: calendars.timeZone,
			closedAt: messageThreads.closedAt,
			unread: sql<number>`${messageThreads.lastNumber} - ${messageThreads.practiceReadUpTo}`,
			// As text: a JavaScript date would drop the microseconds the order is made of.
			lastAt: sql<string>`${messageThreads.lastMessageAt}::text`,
		})
		.from(messageThreads)
		.innerJoin(appointments, eq(appointments.id, messageThreads.appointmentId))
		.innerJoin(calendars, eq(calendars.id, appointments.calendarId))
		.where(
			and(
				eq(messageThreads.organizationId, staff.organizationId),
				gt(messageThreads.lastNumber, 0),
				staffReach(staff),
				cursor
					? sql`(${messageThreads.lastMessageAt}, ${messageThreads.appointmentId}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`
					: undefined,
			),
		)
		.orderBy(desc(messageThreads.lastMessageAt), desc(messageThreads.appointmentId))
		.limit(BOOKING_LIMITS.messageThreadsPage + 1);
	const page = rows.slice(0, BOOKING_LIMITS.messageThreadsPage);
	const patients = await readAppointmentPatients(
		rt.db,
		staffAudit(rt, staff, "messages_list"),
		page.map((row) => row.id),
		["firstName", "lastName"],
	);
	const last = page.at(-1);
	return {
		items: page.map((row) => ({
			appointmentId: row.id,
			patient: {
				firstName: patients.get(row.id)?.firstName ?? null,
				lastName: patients.get(row.id)?.lastName ?? null,
			},
			startsAt: row.startsAt,
			timeZone: row.timeZone,
			closed: row.closedAt !== null,
			unread: row.unread,
			lastAt: new Date(row.lastAt),
		})),
		nextCursor: rows.length > page.length && last ? { at: last.lastAt, id: last.id } : null,
	};
}

/**
 * For the agenda's own list: the entries whose thread can be opened, with how many messages the
 * practice has not read. An appointment that is over and silent has none.
 */
export async function entryThreads(
	rt: BookingRuntime,
	rows: readonly AppointmentRow[],
): Promise<Map<string, { unread: number }>> {
	const reachable = patientMessagesEnabled()
		? rows.filter(
				(row) =>
					row.kind === "appointment" && row.purgedAt === null && row.emailVerifiedAt !== null,
			)
		: [];
	if (reachable.length === 0) return new Map();
	const threads = new Map(
		(
			await rt.db
				.select()
				.from(messageThreads)
				.where(
					inArray(
						messageThreads.appointmentId,
						reachable.map((row) => row.id),
					),
				)
		).map((thread) => [thread.appointmentId, thread]),
	);
	const nowMs = rt.nowMs();
	return new Map(
		reachable.flatMap((row) => {
			const thread = threads.get(row.id);
			const written = thread?.lastNumber ?? 0;
			const state = messageThreadState({
				side: "practice",
				status: statusOf(row, nowMs),
				endsAtMs: row.endsAt.getTime(),
				closed: thread?.closedAt != null,
				patientsMayWrite: true,
				messages: written,
				nowMs,
			});
			if (written === 0 && state === "over") return [];
			return [[row.id, { unread: written - (thread?.practiceReadUpTo ?? 0) }] as const];
		}),
	);
}

/** For an account's copy of its data: what it wrote itself in a practice, and nothing of others. */
export async function messagesWrittenBy(db: Executor, organizationId: string, userId: string) {
	const messages = await readMessages(
		db,
		{ organizationId, actor: `user:${userId}`, userId, purpose: "account_export" },
		{ authorUserId: userId },
	);
	return messages.map(({ text, createdAt }) => ({ writtenAt: createdAt, text }));
}

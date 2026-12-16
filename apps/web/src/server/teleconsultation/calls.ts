import { appointments, calendars, practitioners, videoConsultations } from "@apercura/db/schema";
import { and, eq, gte, isNull, lt, type SQL } from "drizzle-orm";
import type { StaffContext } from "~/server/booking/agenda";
import { BookingError } from "~/server/booking/errors";
import { type BookingRuntime, limit } from "~/server/booking/runtime";
import type { Executor, Transaction } from "~/server/db-executor";
import { hashOpaqueToken, readAppointmentPatients, writeAudit } from "~/server/phi";
import { hostedAgendasOf } from "~/server/structures/agendas/access";
import { CALL_LIMITS, type LivekitConfig, livekitConfig, teleconsultationEnabled } from "./config";
import { closeRoom, openRoom } from "./rooms";
import { type CallRole, newRoomName, participantToken } from "./token";
import { callState, callWindow, isWaiting } from "./window";

/*
 * The call of an appointment booked by video.
 *
 * - The practitioner opens it: a room with a random name is created on the media server, for two.
 * - The patient waits on their own page, which gives a sign of life every few seconds; the media
 *   server knows nothing of them until the practitioner lets them in.
 * - Each side gets a token for that one room and role, valid for two minutes, asked for when it
 *   connects. Nobody gets one outside the link's hours, unless the call is still under way.
 * - Ending the call deletes the room, which disconnects both sides.
 *
 * Kept: started, ended, and which side came. Opening, joining and ending are written to the
 * practice's access log.
 */

/**
 * Who may hold a call: the practice's owners and practitioners, and a locum in their place. On an
 * agenda a structure runs, only the practitioner whose agenda it is: whoever runs the structure or
 * its page is not in the consultation, and sees who waits like an assistant.
 */
export interface CallStaff extends StaffContext {
	role: string;
	isStructure: boolean;
}

async function mayJoin(rt: BookingRuntime, staff: CallStaff, row: Call): Promise<boolean> {
	// A locum, or the practitioner of a hosted agenda: `ofStaff` held them to what is theirs.
	if (staff.scope !== null) return true;
	if (!staff.isStructure) {
		return staff.role.split(",").some((name) => ["owner", "practitioner"].includes(name.trim()));
	}
	// The practitioner may also be of the structure's team, whose role then stands for them.
	const { userId, organizationId } = staff;
	const hosted = await hostedAgendasOf(rt.db, { userId, organizationId, nowMs: rt.nowMs() });
	return hosted.some(
		({ scope }) => scope.practitionerId === row.practitionerId && scope.from <= row.startsAt,
	);
}

/** What a browser needs to connect to its side of the call. */
export interface CallAccess {
	url: string;
	token: string;
}

function mediaServer(): LivekitConfig {
	const config = teleconsultationEnabled() ? livekitConfig() : null;
	if (!config) throw new BookingError("NOT_FOUND");
	return config;
}

const call = {
	appointmentId: appointments.id,
	organizationId: appointments.organizationId,
	practitionerId: appointments.practitionerId,
	status: appointments.status,
	startsAt: appointments.startsAt,
	endsAt: appointments.endsAt,
	timeZone: calendars.timeZone,
	titleCode: practitioners.titleCode,
	practitionerFirstName: practitioners.firstName,
	practitionerLastName: practitioners.lastName,
	roomName: videoConsultations.roomName,
	patientWaitingAt: videoConsultations.patientWaitingAt,
	admittedAt: videoConsultations.admittedAt,
	startedAt: videoConsultations.startedAt,
	endedAt: videoConsultations.endedAt,
};

async function findCall(db: Executor, where: SQL | undefined) {
	const [row] = await db
		.select(call)
		.from(videoConsultations)
		.innerJoin(appointments, eq(appointments.id, videoConsultations.appointmentId))
		.innerJoin(calendars, eq(calendars.id, appointments.calendarId))
		.innerJoin(practitioners, eq(practitioners.id, appointments.practitionerId))
		.where(and(eq(appointments.kind, "appointment"), isNull(appointments.purgedAt), where))
		.limit(1);
	if (!row) throw new BookingError("NOT_FOUND");
	return row;
}

type Call = Awaited<ReturnType<typeof findCall>>;

/** The practice's own appointments only and, for a locum, those of their access. */
const ofStaff = ({ organizationId, scope }: StaffContext, appointmentId: string) =>
	and(
		eq(appointments.id, appointmentId),
		eq(appointments.organizationId, organizationId),
		scope
			? and(
					eq(appointments.practitionerId, scope.practitionerId),
					gte(appointments.startsAt, scope.from),
					lt(appointments.startsAt, scope.until),
				)
			: undefined,
	);

const isOpen = (row: Call, nowMs: number) => callState(row, nowMs) === "open";

/**
 * Reads the call again under a lock: two people may open, admit or end it at once, or its agenda
 * change hands.
 */
async function locked(tx: Transaction, { appointmentId, organizationId }: Call) {
	const [row] = await tx
		.select({
			roomName: videoConsultations.roomName,
			admittedAt: videoConsultations.admittedAt,
			startedAt: videoConsultations.startedAt,
			endedAt: videoConsultations.endedAt,
		})
		.from(videoConsultations)
		.where(
			and(
				eq(videoConsultations.appointmentId, appointmentId),
				eq(videoConsultations.organizationId, organizationId),
			),
		)
		.for("update");
	if (!row) throw new BookingError("NOT_FOUND");
	return row;
}

const auditOf = (rt: BookingRuntime, row: Call, staff: CallStaff | null) => ({
	organizationId: row.organizationId,
	actor: staff ? `user:${staff.userId}` : "patient",
	...(staff ? { userId: staff.userId } : {}),
	purpose: "video_call",
	requestId: rt.requestId,
	ipHash: rt.ipHash,
});

const recordCall = (
	tx: Executor,
	rt: BookingRuntime,
	row: Call,
	staff: CallStaff | null,
	action: "join_call" | "admit_call" | "end_call",
) =>
	writeAudit(tx, auditOf(rt, row, staff), {
		action,
		subjectTable: "appointments",
		subjectIds: [row.appointmentId],
	});

const limitJoins = (rt: BookingRuntime, row: Call, role: CallRole) =>
	limit(rt, `video-join:${role}:${row.appointmentId}`, CALL_LIMITS.joinsPerCall);

// ---------------------------------------------------------------------------
// The practice's side
// ---------------------------------------------------------------------------

/** `teleconsultation.state`: the call as the agenda shows it, without any patient data. */
export async function staffCall(rt: BookingRuntime, staff: CallStaff, appointmentId: string) {
	mediaServer();
	const row = await findCall(rt.db, ofStaff(staff, appointmentId));
	const nowMs = rt.nowMs();
	const state = callState(row, nowMs);
	return {
		state,
		...callWindow(row),
		startsAt: row.startsAt,
		endsAt: row.endsAt,
		timeZone: row.timeZone,
		patientWaiting: state === "open" && isWaiting(row.patientWaitingAt, nowMs),
		admitted: row.admittedAt !== null,
		startedAt: row.startedAt,
		endedAt: row.endedAt,
		/** An assistant sees who waits, and never enters a consultation. */
		mayJoin: await mayJoin(rt, staff, row),
	};
}

async function callToHold(rt: BookingRuntime, staff: CallStaff, appointmentId: string) {
	const config = mediaServer();
	const row = await findCall(rt.db, ofStaff(staff, appointmentId));
	if (!(await mayJoin(rt, staff, row))) throw new BookingError("OUTSIDE_ACCESS");
	return { config, row };
}

/**
 * `teleconsultation.open`: opens the room, or joins it again, and names the patient to whoever
 * will receive them. A call ended by mistake opens again in a new room, where the patient has to
 * be let in once more.
 */
export async function openCall(
	rt: BookingRuntime,
	staff: CallStaff,
	appointmentId: string,
): Promise<CallAccess & { patient: { firstName: string | null; lastName: string | null } }> {
	const { config, row } = await callToHold(rt, staff, appointmentId);
	if (!isOpen(row, rt.nowMs())) throw new BookingError("TRANSITION_REFUSED");
	await limitJoins(rt, row, "practitioner");
	const room = await rt.db.transaction(async (tx) => {
		const current = await locked(tx, row);
		const reopened = current.endedAt !== null;
		const name = current.roomName && !reopened ? current.roomName : newRoomName();
		await tx
			.update(videoConsultations)
			.set({
				roomName: name,
				practitionerPresent: true,
				...(reopened ? { endedAt: null, admittedAt: null } : {}),
			})
			.where(eq(videoConsultations.appointmentId, row.appointmentId));
		await recordCall(tx, rt, row, staff, "join_call");
		return name;
	});
	await openRoom(config, room);
	const patient = (
		await readAppointmentPatients(
			rt.db,
			auditOf(rt, row, staff),
			[row.appointmentId],
			["firstName", "lastName"],
		)
	).get(row.appointmentId);
	return {
		url: config.url,
		token: await participantToken(config, { room, role: "practitioner" }, rt.nowMs()),
		patient: { firstName: patient?.firstName ?? null, lastName: patient?.lastName ?? null },
	};
}

/** `teleconsultation.admit`: lets the waiting patient in. The consultation starts here. */
export async function admitPatient(rt: BookingRuntime, staff: CallStaff, appointmentId: string) {
	const { row } = await callToHold(rt, staff, appointmentId);
	const nowMs = rt.nowMs();
	if (!isOpen(row, nowMs)) throw new BookingError("TRANSITION_REFUSED");
	await rt.db.transaction(async (tx) => {
		const current = await locked(tx, row);
		// Only into a room the practitioner has opened.
		if (!current.roomName || current.endedAt) throw new BookingError("TRANSITION_REFUSED");
		if (current.admittedAt) return;
		const now = new Date(nowMs);
		await tx
			.update(videoConsultations)
			.set({ admittedAt: now, startedAt: current.startedAt ?? now })
			.where(eq(videoConsultations.appointmentId, row.appointmentId));
		await recordCall(tx, rt, row, staff, "admit_call");
	});
	return { admitted: true };
}

/**
 * `teleconsultation.end`: ends the call for both sides. It is over for this server at once; the
 * scheduled job closes the room if the media server could not be reached.
 */
export async function endCall(rt: BookingRuntime, staff: CallStaff, appointmentId: string) {
	const { config, row } = await callToHold(rt, staff, appointmentId);
	const now = new Date(rt.nowMs());
	const room = await rt.db.transaction(async (tx) => {
		const current = await locked(tx, row);
		if (!current.roomName || current.endedAt) return null;
		await tx
			.update(videoConsultations)
			.set({ endedAt: now, admittedAt: null, patientWaitingAt: null })
			.where(eq(videoConsultations.appointmentId, row.appointmentId));
		await recordCall(tx, rt, row, staff, "end_call");
		return current.roomName;
	});
	if (room) {
		try {
			await closeRoom(config, room);
			await forgetRoom(rt.db, row.appointmentId, room);
		} catch (error) {
			console.error("A video consultation's room is left to the scheduled job:", error);
		}
	}
	return { ended: true };
}

/** Erases the name of a room that is closed, unless the call was opened again meanwhile. */
export async function forgetRoom(db: Executor, appointmentId: string, room: string) {
	await db
		.update(videoConsultations)
		.set({ roomName: null })
		.where(
			and(
				eq(videoConsultations.appointmentId, appointmentId),
				eq(videoConsultations.roomName, room),
			),
		);
}

// ---------------------------------------------------------------------------
// The patient's side
// ---------------------------------------------------------------------------

/** The patient's link carries the token of their manage page: one secret per appointment. */
async function patientCall(rt: BookingRuntime, token: string) {
	const config = mediaServer();
	await limit(rt, rt.clientKey("video-call"), CALL_LIMITS.patientPerIp);
	return {
		config,
		row: await findCall(rt.db, eq(appointments.manageTokenHash, hashOpaqueToken(token))),
	};
}

/**
 * `teleconsultation.patient.status`: what the patient's page shows. With `waiting`, it also tells
 * the practice they are in the waiting room.
 */
export async function patientStatus(
	rt: BookingRuntime,
	input: { token: string; waiting: boolean },
) {
	const { row } = await patientCall(rt, input.token);
	const nowMs = rt.nowMs();
	const state = callState(row, nowMs);
	const ended = row.endedAt !== null;
	if (input.waiting && state === "open" && !ended) {
		await rt.db
			.update(videoConsultations)
			.set({ patientWaitingAt: new Date(nowMs) })
			.where(
				and(
					eq(videoConsultations.appointmentId, row.appointmentId),
					isNull(videoConsultations.endedAt),
				),
			);
	}
	// Ended before closed: a call that ran past its link's hours still ends for both.
	const phase =
		ended && state !== "early"
			? ("ended" as const)
			: state === "open" && row.admittedAt
				? ("admitted" as const)
				: state;
	return {
		phase,
		...callWindow(row),
		startsAt: row.startsAt,
		timeZone: row.timeZone,
		practitioner: {
			titleCode: row.titleCode,
			firstName: row.practitionerFirstName,
			lastName: row.practitionerLastName,
		},
	};
}

/** `teleconsultation.patient.join`: the patient's way in, once the practitioner let them in. */
export async function joinAsPatient(rt: BookingRuntime, token: string): Promise<CallAccess> {
	const { config, row } = await patientCall(rt, token);
	if (!isOpen(row, rt.nowMs())) throw new BookingError("TRANSITION_REFUSED");
	await limitJoins(rt, row, "patient");
	const room = await rt.db.transaction(async (tx) => {
		const current = await locked(tx, row);
		if (!current.roomName || !current.admittedAt || current.endedAt) {
			throw new BookingError("TRANSITION_REFUSED");
		}
		await tx
			.update(videoConsultations)
			.set({ patientPresent: true })
			.where(eq(videoConsultations.appointmentId, row.appointmentId));
		await recordCall(tx, rt, row, null, "join_call");
		return current.roomName;
	});
	return {
		url: config.url,
		token: await participantToken(config, { room, role: "patient" }, rt.nowMs()),
	};
}

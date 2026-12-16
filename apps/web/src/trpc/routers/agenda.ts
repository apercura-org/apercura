import { PATIENT_MESSAGE_MAX_LENGTH } from "@apercura/core/booking";
import { APPOINTMENT_STATUSES } from "@apercura/db/schema";
import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import type { AgendaScope } from "~/server/auth/access";
import {
	blockTime,
	cancelEntry,
	createEntry,
	decideRequest,
	listAgenda,
	listAgendaCalendars,
	markNoShow,
	type StaffContext,
} from "~/server/booking/agenda";
import { asTrpc } from "~/server/booking/errors";
import {
	listThreads,
	markThreadRead,
	practiceThread,
	sendPracticeMessage,
	setThreadClosed,
	unreadThreads,
} from "~/server/booking/patient-messages";
import { bookingRuntime } from "../booking-runtime";
import { createTRPCRouter, memberProcedure } from "../init";
import { assertMayHoldAgendas } from "./agenda-access";
import { homeAddress } from "./booking";

const name = z.string().trim().min(1).max(100);

const staff = (ctx: {
	organizationId: string;
	user: { id: string };
	agendaScope: AgendaScope | null;
}): StaffContext => ({
	organizationId: ctx.organizationId,
	userId: ctx.user.id,
	scope: ctx.agendaScope,
});

/**
 * A practice's agenda, or a structure's while structures may run agendas: its team's, and the
 * practitioner's whose agenda it is (held to it by `scope`).
 */
const agendaMember = (permissions: { agenda: ("read" | "write")[] }) =>
	memberProcedure(permissions, { of: "any" }).use(({ ctx, next }) => {
		assertMayHoldAgendas(ctx);
		return next();
	});

/**
 * Messages with the patient of an appointment (FEATURE_PATIENT_MESSAGES, docs/patient-messages.md):
 * reached like the appointment itself, by the same people. NOT_FOUND when they are off.
 */
const messagesRouter = createTRPCRouter({
	/** The threads of the practice, latest first; names decrypted with an audit row. */
	list: agendaMember({ agenda: ["read"] })
		.input(
			z.object({
				cursor: z
					.object({
						at: z
							.string()
							.max(40)
							.regex(/^[\d :.+-]+$/),
						id: z.uuid(),
					})
					.nullish(),
			}),
		)
		.query(({ ctx, input }) =>
			asTrpc(() => listThreads(bookingRuntime(ctx), staff(ctx), input.cursor ?? null)),
		),
	unread: agendaMember({ agenda: ["read"] }).query(({ ctx }) =>
		asTrpc(() => unreadThreads(bookingRuntime(ctx), staff(ctx))),
	),
	get: agendaMember({ agenda: ["read"] })
		.input(z.object({ appointmentId: z.uuid() }))
		.query(({ ctx, input }) =>
			asTrpc(() => practiceThread(bookingRuntime(ctx), staff(ctx), input.appointmentId)),
		),
	send: agendaMember({ agenda: ["write"] })
		.input(
			z.object({ appointmentId: z.uuid(), text: z.string().max(PATIENT_MESSAGE_MAX_LENGTH * 2) }),
		)
		.mutation(({ ctx, input }) =>
			asTrpc(() => sendPracticeMessage(bookingRuntime(ctx), staff(ctx), input)),
		),
	setClosed: agendaMember({ agenda: ["write"] })
		.input(z.object({ appointmentId: z.uuid(), closed: z.boolean() }))
		.mutation(({ ctx, input }) =>
			asTrpc(() => setThreadClosed(bookingRuntime(ctx), staff(ctx), input)),
		),
	read: agendaMember({ agenda: ["read"] })
		.input(z.object({ appointmentId: z.uuid(), upTo: z.number().int().min(0).max(1_000) }))
		.mutation(({ ctx, input }) =>
			asTrpc(() => markThreadRead(bookingRuntime(ctx), staff(ctx), input)),
		),
});

/**
 * The practice's agenda (plan §9). Second factor and membership checked on every call; every
 * query is scoped by the organization read from the database, never by the client. A locum's
 * temporary access reaches these procedures and no other: each passes its scope on (`staff`).
 */
export const agendaRouter = createTRPCRouter({
	/** Entries in a range (at most 6 weeks), patient data decrypted with an audit row. */
	list: agendaMember({ agenda: ["read"] })
		.input(
			z.object({
				calendarId: z.uuid().optional(),
				from: z.date(),
				to: z.date(),
				statuses: z.array(z.enum(APPOINTMENT_STATUSES)).max(9).optional(),
			}),
		)
		.query(({ ctx, input }) => asTrpc(() => listAgenda(bookingRuntime(ctx), staff(ctx), input))),

	/** Calendars, sites, types and opening hours: what drawing the agenda needs (no patient data). */
	calendars: agendaMember({ agenda: ["read"] }).query(({ ctx }) =>
		asTrpc(() => listAgendaCalendars(bookingRuntime(ctx), staff(ctx))),
	),

	/** An appointment taken by phone: confirmed at once, outside the opening hours if need be. */
	create: agendaMember({ agenda: ["write"] })
		.input(
			z.object({
				calendarId: z.uuid(),
				typeId: z.uuid(),
				startsAt: z.date(),
				patient: z.object({
					firstName: name,
					lastName: name,
					email: z.string().trim().max(254).nullish(),
					phone: z.string().trim().max(32).nullish(),
					/** Home visits: optional for the practice, which may know the address already. */
					homeAddress: homeAddress.nullish(),
				}),
				locale: z.enum(LOCALES).default("fr"),
				idempotencyKey: z.uuid().optional(),
			}),
		)
		.mutation(({ ctx, input }) =>
			asTrpc(() => createEntry(bookingRuntime(ctx), staff(ctx), input)),
		),

	block: agendaMember({ agenda: ["write"] })
		.input(z.object({ calendarId: z.uuid(), startsAt: z.date(), endsAt: z.date() }))
		.mutation(({ ctx, input }) => asTrpc(() => blockTime(bookingRuntime(ctx), staff(ctx), input))),

	cancel: agendaMember({ agenda: ["write"] })
		.input(z.object({ appointmentId: z.uuid(), message: z.string().trim().max(500).nullish() }))
		.mutation(({ ctx, input }) =>
			asTrpc(() => cancelEntry(bookingRuntime(ctx), staff(ctx), input)),
		),

	/** Accept or decline a pending request. */
	decide: agendaMember({ agenda: ["write"] })
		.input(z.object({ appointmentId: z.uuid(), decision: z.enum(["approve", "decline"]) }))
		.mutation(({ ctx, input }) =>
			asTrpc(() => decideRequest(bookingRuntime(ctx), staff(ctx), input)),
		),

	noShow: agendaMember({ agenda: ["write"] })
		.input(z.object({ appointmentId: z.uuid() }))
		.mutation(({ ctx, input }) => asTrpc(() => markNoShow(bookingRuntime(ctx), staff(ctx), input))),

	messages: messagesRouter,
});

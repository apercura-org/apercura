import { z } from "zod";
import type { AgendaScope } from "~/server/auth/access";
import { asTrpc } from "~/server/booking/errors";
import {
	admitPatient,
	type CallStaff,
	endCall,
	joinAsPatient,
	openCall,
	patientStatus,
	staffCall,
} from "~/server/teleconsultation/calls";
import { listVideoTypes, setVideoType } from "~/server/teleconsultation/types";
import { assertSameOrigin, bookingRuntime } from "../booking-runtime";
import { createTRPCRouter, memberProcedure, publicProcedure } from "../init";
import { assertMayHoldAgendas } from "./agenda-access";

const appointment = z.object({ appointmentId: z.uuid() });
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const staff = (ctx: {
	organizationId: string;
	user: { id: string };
	agendaScope: AgendaScope | null;
	memberRole: string;
	isStructure: boolean;
}): CallStaff => ({
	organizationId: ctx.organizationId,
	userId: ctx.user.id,
	scope: ctx.agendaScope,
	role: ctx.memberRole,
	isStructure: ctx.isStructure,
});

/** A practice's team, or a structure's for the agendas it runs, as `agenda.*` allows them. */
const agendaMember = (action: "read" | "write" | "open") =>
	memberProcedure({ agenda: [action] }, { of: "any" }).use(({ ctx, next }) => {
		assertMayHoldAgendas(ctx);
		return next();
	});

/** The patient's page posts its token in a body, same-origin only, as the manage page does. */
const patientMutation = publicProcedure.use(({ ctx, next }) => {
	assertSameOrigin(ctx.headers);
	return next();
});

/**
 * Consultations by video (FEATURE_TELECONSULTATION: every procedure answers NOT_FOUND without
 * it). No answer names the room: a token holds it, signed for one side and two minutes.
 */
export const teleconsultationRouter = createTRPCRouter({
	/** The types of a calendar held by video (owners, as the rest of the booking settings). */
	types: agendaMember("open")
		.input(z.object({ calendarId: z.uuid() }))
		.query(({ ctx, input }) =>
			asTrpc(() => listVideoTypes(bookingRuntime(ctx), staff(ctx), input)),
		),

	setType: agendaMember("open")
		.input(z.object({ typeId: z.uuid(), video: z.boolean() }))
		.mutation(({ ctx, input }) =>
			asTrpc(() => setVideoType(bookingRuntime(ctx), staff(ctx), input)),
		),

	/** Whether the link is open and the patient waits: no patient data. */
	state: agendaMember("read")
		.input(appointment)
		.query(({ ctx, input }) =>
			asTrpc(() => staffCall(bookingRuntime(ctx), staff(ctx), input.appointmentId)),
		),

	open: agendaMember("write")
		.input(appointment)
		.mutation(({ ctx, input }) =>
			asTrpc(() => openCall(bookingRuntime(ctx), staff(ctx), input.appointmentId)),
		),

	admit: agendaMember("write")
		.input(appointment)
		.mutation(({ ctx, input }) =>
			asTrpc(() => admitPatient(bookingRuntime(ctx), staff(ctx), input.appointmentId)),
		),

	end: agendaMember("write")
		.input(appointment)
		.mutation(({ ctx, input }) =>
			asTrpc(() => endCall(bookingRuntime(ctx), staff(ctx), input.appointmentId)),
		),

	patient: createTRPCRouter({
		status: patientMutation
			.input(z.object({ token, waiting: z.boolean() }))
			.mutation(({ ctx, input }) => asTrpc(() => patientStatus(bookingRuntime(ctx), input))),

		join: patientMutation
			.input(z.object({ token }))
			.mutation(({ ctx, input }) => asTrpc(() => joinAsPatient(bookingRuntime(ctx), input.token))),
	}),
});

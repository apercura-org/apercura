import { TRAVEL_PACES } from "@apercura/core/booking";
import { TRAVEL_MODES } from "@apercura/db/schema";
import { z } from "zod";
import type { AgendaScope } from "~/server/auth/access";
import type { StaffContext } from "~/server/booking/agenda";
import { asTrpc } from "~/server/booking/errors";
import { moveVisits, proposeDay, readRound, setMovable } from "~/server/booking/home-rounds/round";
import { readRoundSettings, saveRoundSettings } from "~/server/booking/home-rounds/settings";
import { bookingRuntime } from "../booking-runtime";
import { createTRPCRouter, memberProcedure } from "../init";
import { assertMayHoldAgendas } from "./agenda-access";

const staff = (ctx: {
	organizationId: string;
	user: { id: string };
	agendaScope: AgendaScope | null;
}): StaffContext => ({
	organizationId: ctx.organizationId,
	userId: ctx.user.id,
	scope: ctx.agendaScope,
});

/** A practice's team, or a structure's for the agendas it runs, as `agenda.*` allows them. */
const agendaMember = (action: "read" | "write" | "open") =>
	memberProcedure({ agenda: [action] }, { of: "any" }).use(({ ctx, next }) => {
		assertMayHoldAgendas(ctx);
		return next();
	});

const calendar = z.object({ calendarId: z.uuid() });
const day = calendar.extend({ date: z.iso.date() });

/**
 * Rounds of home visits (FEATURE_HOME_ROUNDS: every procedure answers NOT_FOUND without it), with
 * the rights of the agenda: whoever reads it sees the round, whoever writes in it moves a visit,
 * and the owner chooses how travel is counted. On an agenda a structure runs, these are its team
 * and the practitioner.
 */
export const homeRoundsRouter = createTRPCRouter({
	day: agendaMember("read")
		.input(day)
		.query(({ ctx, input }) => asTrpc(() => readRound(bookingRuntime(ctx), staff(ctx), input))),

	proposal: agendaMember("read")
		.input(day)
		.query(({ ctx, input }) => asTrpc(() => proposeDay(bookingRuntime(ctx), staff(ctx), input))),

	setMovable: agendaMember("write")
		.input(z.object({ appointmentId: z.uuid(), movable: z.boolean() }))
		.mutation(({ ctx, input }) => asTrpc(() => setMovable(bookingRuntime(ctx), staff(ctx), input))),

	/** The times the practice confirmed, all of them or none. */
	move: agendaMember("write")
		.input(
			calendar.extend({
				moves: z
					.array(
						z.object({
							appointmentId: z.uuid(),
							startsAt: z.date(),
							revision: z.number().int().min(1),
						}),
					)
					.min(1)
					.max(50),
			}),
		)
		.mutation(({ ctx, input }) => asTrpc(() => moveVisits(bookingRuntime(ctx), staff(ctx), input))),

	settings: agendaMember("open")
		.input(calendar)
		.query(({ ctx, input }) =>
			asTrpc(() => readRoundSettings(bookingRuntime(ctx), staff(ctx), input.calendarId)),
		),

	saveSettings: agendaMember("open")
		.input(calendar.extend({ travelMode: z.enum(TRAVEL_MODES), pace: z.enum(TRAVEL_PACES) }))
		.mutation(({ ctx, input }) =>
			asTrpc(() => saveRoundSettings(bookingRuntime(ctx), staff(ctx), input)),
		),
});

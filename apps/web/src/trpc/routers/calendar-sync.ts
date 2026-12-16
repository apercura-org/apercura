import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import { ACCOUNT_PROVIDERS } from "~/server/booking/calendar-sync/accounts/config";
import { startAccountLink } from "~/server/booking/calendar-sync/accounts/connect";
import { asSyncTrpc } from "~/server/booking/calendar-sync/errors";
import {
	chooseCalendars,
	type LinkTarget,
	linkCaldav,
	linkIcs,
	linkStatus,
	refreshLink,
	remoteCalendars,
	unlink,
} from "~/server/booking/calendar-sync/links";
import { bookingRuntime } from "../booking-runtime";
import { createTRPCRouter, memberProcedure } from "../init";

/** Owners only, as the rest of the booking settings. */
const owner = memberProcedure({ agenda: ["open"] });

const calendar = z.object({ calendarId: z.uuid() });
const remoteId = z.string().min(1).max(64);

const target = (
	ctx: { organizationId: string; user: { id: string } },
	input: { calendarId: string },
): LinkTarget => ({
	organizationId: ctx.organizationId,
	userId: ctx.user.id,
	calendarId: input.calendarId,
});

/**
 * The practitioner's own calendar behind a bookable one (FEATURE_CALENDAR_SYNC: every procedure
 * answers NOT_FOUND without it). No answer ever holds an address or a credential that was stored.
 */
export const calendarSyncRouter = createTRPCRouter({
	status: owner
		.input(calendar)
		.query(({ ctx, input }) =>
			asSyncTrpc(() => linkStatus(bookingRuntime(ctx), target(ctx, input))),
		),

	linkIcs: owner
		.input(calendar.extend({ address: z.string().trim().min(1).max(2000) }))
		.mutation(({ ctx, input }) =>
			asSyncTrpc(() => linkIcs(bookingRuntime(ctx), target(ctx, input), input.address)),
		),

	linkCaldav: owner
		.input(
			calendar.extend({
				server: z.string().trim().min(1).max(2000),
				username: z.string().trim().min(1).max(320),
				password: z.string().min(1).max(500),
			}),
		)
		.mutation(({ ctx, input: { server, username, password, ...input } }) =>
			asSyncTrpc(() =>
				linkCaldav(bookingRuntime(ctx), target(ctx, input), { server, username, password }),
			),
		),

	/**
	 * The page of Google or Microsoft where the person gives an access to their calendar; they come
	 * back through `/api/pro/calendar-account/[provider]`. Also to connect again.
	 */
	startAccount: owner
		.input(
			calendar.extend({
				provider: z.enum(ACCOUNT_PROVIDERS),
				withWriting: z.boolean(),
				locale: z.enum(LOCALES),
			}),
		)
		.mutation(({ ctx, input }) =>
			asSyncTrpc(() =>
				startAccountLink(
					bookingRuntime(ctx),
					{ ...target(ctx, input), sessionId: ctx.session.id },
					{
						provider: input.provider,
						withWriting: input.withWriting,
						locale: input.locale,
					},
				),
			),
		),

	/** The calendars of the linked account, asked to its server. */
	remoteCalendars: owner
		.input(calendar)
		.query(({ ctx, input }) =>
			asSyncTrpc(() => remoteCalendars(bookingRuntime(ctx), target(ctx, input))),
		),

	choose: owner
		.input(
			calendar.extend({
				read: z.array(remoteId).max(100),
				writeTo: remoteId.nullable(),
				withReason: z.boolean(),
			}),
		)
		.mutation(({ ctx, input: { read, writeTo, withReason, ...input } }) =>
			asSyncTrpc(() =>
				chooseCalendars(bookingRuntime(ctx), target(ctx, input), { read, writeTo, withReason }),
			),
		),

	refresh: owner
		.input(calendar)
		.mutation(({ ctx, input }) =>
			asSyncTrpc(() => refreshLink(bookingRuntime(ctx), target(ctx, input))),
		),

	unlink: owner
		.input(calendar)
		.mutation(({ ctx, input }) =>
			asSyncTrpc(() => unlink(bookingRuntime(ctx), target(ctx, input))),
		),
});

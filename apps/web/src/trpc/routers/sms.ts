import { SMS_DELAYS } from "@apercura/core/sms";
import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import { asTrpc } from "~/server/booking/errors";
import { SMS_CAP } from "~/server/sms/cap";
import { saveSmsSettings, smsSettingsOf } from "~/server/sms/settings";
import { createTRPCRouter, memberProcedure } from "../init";
import { assertMayHoldAgendas } from "./agenda-access";

/**
 * Owners only, as the rest of the booking settings: of a practice, or of a structure for the
 * agendas it runs.
 */
const owner = memberProcedure({ agenda: ["open"] }, { of: "any" }).use(({ ctx, next }) => {
	assertMayHoldAgendas(ctx);
	return next();
});

/**
 * Reminders of appointments by text message, for the whole practice (FEATURE_SMS: both answer
 * NOT_FOUND without it). The patient's side is in `booking.hold` and `booking.manage.declineSms`.
 */
export const smsRouter = createTRPCRouter({
	settings: owner.input(z.object({ locale: z.enum(LOCALES) })).query(({ ctx, input }) =>
		asTrpc(() =>
			smsSettingsOf(ctx.db(), {
				organizationId: ctx.organizationId,
				locale: input.locale,
				nowMs: (ctx.now ?? Date.now)(),
			}),
		),
	),

	update: owner
		.input(
			z.object({
				enabled: z.boolean(),
				delayHours: z.literal(SMS_DELAYS),
				monthlyCap: z.number().int().min(SMS_CAP.min).max(SMS_CAP.max),
			}),
		)
		.mutation(({ ctx, input: { enabled, delayHours, monthlyCap } }) =>
			asTrpc(() =>
				saveSmsSettings(
					ctx.db(),
					ctx.organizationId,
					{ enabled, delayHours, monthlyCap },
					(ctx.now ?? Date.now)(),
				),
			),
		),
});

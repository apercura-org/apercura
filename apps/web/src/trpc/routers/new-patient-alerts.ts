import { NEW_PATIENT_ALERT_RADII } from "@apercura/core/new-patient-alerts";
import { z } from "zod";
import { LOCALES, marketOf } from "~/i18n/locales";
import { asTrpc } from "~/server/booking/errors";
import { askNewPatientAlert } from "~/server/new-patient-alerts/service";
import { assertSameOrigin, bookingRuntime } from "../booking-runtime";
import { createTRPCRouter, publicProcedure } from "../init";

/**
 * "Tell me when a practitioner nearby takes new patients", without an account. NOT_FOUND unless
 * FEATURE_NEW_PATIENT_ALERTS is on. Seeing, changing and stopping go through the signed link of the
 * messages (`/api/new-patient-alerts`), never through here.
 */
export const newPatientAlertsRouter = createTRPCRouter({
	ask: publicProcedure
		.input(
			z.object({
				listingSlug: z
					.string()
					.max(100)
					.regex(/^[a-z0-9-]+$/),
				placeId: z.number().int().positive().max(2_147_483_647),
				radiusKm: z.literal([...NEW_PATIENT_ALERT_RADII]),
				email: z.string().trim().min(3).max(254),
				/** France's pages only: its messages are written in their languages. */
				locale: z.enum(LOCALES).refine((locale) => marketOf(locale) === "FR"),
				altcha: z.string().min(16).max(8192),
				/** Honeypot: hidden from people, filled by naive bots. */
				website: z.string().max(0).optional(),
			}),
		)
		.mutation(({ ctx, input: { altcha, website: _honeypot, ...input } }) => {
			assertSameOrigin(ctx.headers);
			return asTrpc(() => askNewPatientAlert(bookingRuntime(ctx), { ...input, proof: altcha }));
		}),
});

import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { LOCALES } from "~/i18n/locales";
import { notificationsEnabled, vapidKeys } from "~/server/notifications/config";
import {
	listDevices,
	pushSubscriptionInput,
	registerDevice,
	removeDevice,
	UnknownPushServiceError,
} from "~/server/notifications/devices";
import {
	listNotifications,
	listPreferences,
	markRead,
	setPreference,
	unreadCount,
} from "~/server/notifications/inbox";
import { NOTIFICATION_TOPICS } from "~/server/notifications/kinds";
import { createTRPCRouter, mfaProcedure } from "../init";

/** With FEATURE_NOTIFICATIONS off there is nothing here, whoever asks. */
const notificationsProcedure = mfaProcedure.use(({ next }) => {
	if (!notificationsEnabled()) throw new TRPCError({ code: "NOT_FOUND" });
	return next();
});

/** The signed-in person's own notifications, their channels and their devices. */
export const notificationsRouter = createTRPCRouter({
	unread: notificationsProcedure.query(({ ctx }) => unreadCount(ctx.db(), ctx.user.id)),

	/** Newest first, written in the page's locale; `cursor` is the last id already shown. */
	list: notificationsProcedure
		.input(z.object({ locale: z.enum(LOCALES), cursor: z.uuid().optional() }))
		.query(({ ctx, input }) =>
			listNotifications(ctx.db(), ctx.user.id, {
				locale: input.locale,
				...(input.cursor ? { cursor: input.cursor } : {}),
			}),
		),

	/** Without an id, all of them. */
	markRead: notificationsProcedure
		.input(z.object({ id: z.uuid().optional() }))
		.mutation(async ({ ctx, input }) => {
			await markRead(ctx.db(), ctx.user.id, input.id);
			return { ok: true as const };
		}),

	settings: notificationsProcedure.query(async ({ ctx }) => {
		const [preferences, devices] = await Promise.all([
			listPreferences(ctx.db(), ctx.user.id),
			listDevices(ctx.db(), ctx.user.id),
		]);
		// The public key a browser subscribes with; null when this server sends no push.
		return { preferences, devices, pushKey: vapidKeys()?.publicKey ?? null };
	}),

	setPreference: notificationsProcedure
		.input(z.object({ topic: z.enum(NOTIFICATION_TOPICS), email: z.boolean(), push: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			await setPreference(ctx.db(), ctx.user.id, input);
			return { ok: true as const };
		}),

	registerDevice: notificationsProcedure
		.input(pushSubscriptionInput)
		.mutation(async ({ ctx, input }) => {
			if (!vapidKeys()) throw new TRPCError({ code: "NOT_FOUND" });
			try {
				await registerDevice(ctx.db(), ctx.user.id, input, ctx.headers.get("user-agent"));
			} catch (error) {
				if (error instanceof UnknownPushServiceError) {
					throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
				}
				throw error;
			}
			return { ok: true as const };
		}),

	removeDevice: notificationsProcedure
		.input(z.object({ id: z.uuid() }))
		.mutation(async ({ ctx, input }) => {
			await removeDevice(ctx.db(), ctx.user.id, input.id);
			return { ok: true as const };
		}),
});

import { z } from "zod";

/**
 * What the practitioner space can be notified of. A module adds a kind here, its messages under
 * `Notifications.kinds.{kind}` in every full catalog, and calls `notify()` in the transaction
 * that makes the event true.
 *
 * The parameters are written to the database, shown on a lock screen and relayed by a browser
 * vendor's push service: ids, dates, counts and public professional names only. Never a
 * patient's data, never free text (a message, a reason): the page it opens shows those.
 */

/** What a person chooses the channels of. */
export const NOTIFICATION_TOPICS = ["bookings", "account", "locum"] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

/** Name of a practitioner as their public page prints it. */
const publicName = z.string().min(1).max(200);
/** An appointment's start (epoch milliseconds) in the practice's time zone. */
const slot = { startsAt: z.number().int(), timeZone: z.string().min(1).max(64) };

const define = <Params extends z.ZodObject>(kind: { topic: NotificationTopic; params: Params }) =>
	kind;

export const NOTIFICATION_KINDS = {
	/** The account is the verified owner of a practitioner's page. */
	claim_approved: define({
		topic: "account",
		params: z.strictObject({ practitioner: publicName }),
	}),
	/** The claim was refused; its reason is on the claim's page and in the email. */
	claim_rejected: define({
		topic: "account",
		params: z.strictObject({ practitioner: publicName }),
	}),
	/** A patient booked a time online. */
	booking_confirmed: define({ topic: "bookings", params: z.strictObject(slot) }),
	/** A patient asks for a time the practice must accept. */
	booking_request: define({ topic: "bookings", params: z.strictObject(slot) }),
} as const;

export type NotificationKind = keyof typeof NOTIFICATION_KINDS;
export type NotificationParams<Kind extends NotificationKind> = z.infer<
	(typeof NOTIFICATION_KINDS)[Kind]["params"]
>;

export function isNotificationKind(value: string): value is NotificationKind {
	return Object.hasOwn(NOTIFICATION_KINDS, value);
}

/** Topics some kind belongs to: the settings never offer one nothing is sent about. */
export const USED_TOPICS: readonly NotificationTopic[] = NOTIFICATION_TOPICS.filter((topic) =>
	Object.values(NOTIFICATION_KINDS).some((kind) => kind.topic === topic),
);

export interface Channels {
	email: boolean;
	push: boolean;
}

/**
 * Channels of an account that chose nothing. Claims and bookings already have emails of their own
 * (server/claims/notify.ts, the booking outbox): a second one about the same event is opt-in.
 */
export const DEFAULT_CHANNELS: Record<NotificationTopic, Channels> = {
	bookings: { email: false, push: true },
	account: { email: false, push: true },
	locum: { email: true, push: true },
};

/** A page of the practitioner space, without locale prefix (same rule as the database's check). */
const PRO_PATH = /^\/pro(?:\/[A-Za-z0-9_-]+)+(?:\?[A-Za-z0-9_=&-]+)?$/;

export function isNotificationPath(path: string): boolean {
	return PRO_PATH.test(path);
}

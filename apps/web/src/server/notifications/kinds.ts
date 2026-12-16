import { z } from "zod";
import { patientMessagesEnabled } from "~/server/booking/config";
import { locumEnabled } from "~/server/locum/config";
import { messagingEnabled } from "~/server/messaging/config";
import { openingsEnabled } from "~/server/openings/config";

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
export const NOTIFICATION_TOPICS = [
	"bookings",
	"patient_messages",
	"account",
	"locum",
	"messages",
] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

/** Name of a practitioner as their public page prints it. */
const publicName = z.string().min(1).max(200);
/** An appointment's start (epoch milliseconds) in the practice's time zone. */
const slot = { startsAt: z.number().int(), timeZone: z.string().min(1).max(64) };

/** First day of a replacement, as a civil date: no name, no place, no practice. */
const replacement = { startsOn: z.iso.date() };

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
	/** To a practitioner: a structure says they work there and asks whether to show it. */
	structure_invitation: define({
		topic: "account",
		params: z.strictObject({ structure: publicName }),
	}),
	/** To the structure: the practitioner agreed. */
	structure_link_accepted: define({
		topic: "account",
		params: z.strictObject({ name: publicName }),
	}),
	/** To the side that did not end it: the other one's page. */
	structure_link_ended: define({ topic: "account", params: z.strictObject({ name: publicName }) }),
	/** To a member of a structure: its owner made them the new one. */
	structure_handed_over: define({
		topic: "account",
		params: z.strictObject({ structure: publicName }),
	}),
	/** A structure offers to run a practitioner's agenda there, or they ask it to. */
	structure_agenda_requested: define({
		topic: "account",
		params: z.strictObject({ name: publicName }),
	}),
	/** The other side agreed: the structure runs the agenda from now on. */
	structure_agenda_accepted: define({
		topic: "account",
		params: z.strictObject({ name: publicName }),
	}),
	structure_agenda_declined: define({
		topic: "account",
		params: z.strictObject({ name: publicName }),
	}),
	/** It is over; the structure honours what was already booked. */
	structure_agenda_ended: define({
		topic: "account",
		params: z.strictObject({ name: publicName }),
	}),
	/** To the practitioner: it is over, and their own practice has the appointments still to come. */
	structure_agenda_handed_over: define({
		topic: "account",
		params: z.strictObject({ name: publicName }),
	}),
	/** A student's licence: they may take replacements until its last day. */
	licence_approved: define({ topic: "account", params: z.strictObject({}) }),
	/** The reason is on the licence's page and in the email, as for a claim. */
	licence_refused: define({ topic: "account", params: z.strictObject({}) }),
	licence_revoked: define({ topic: "account", params: z.strictObject({}) }),
	/** A month before the last day: time to send the next one. */
	licence_expiring: define({ topic: "account", params: z.strictObject({ until: z.iso.date() }) }),
	/** To the owner: a paid service stopped for the period, at the cap they set. */
	billing_cap_reached: define({ topic: "account", params: z.strictObject({}) }),
	/** A patient booked a time online. */
	booking_confirmed: define({ topic: "bookings", params: z.strictObject(slot) }),
	/** A patient asks for a time the practice must accept. */
	booking_request: define({ topic: "bookings", params: z.strictObject(slot) }),
	/** A patient wrote about an appointment: when it is, never who wrote nor a word of it. */
	patient_message: define({ topic: "patient_messages", params: z.strictObject(slot) }),
	/** New replacements suit a locum: one for all of them, once an hour at most. */
	locum_missions: define({
		topic: "locum",
		params: z.strictObject({ count: z.number().int().positive() }),
	}),
	/** One that starts within 48 hours suits them. */
	locum_mission_urgent: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the practice: someone applied to one of its missions. */
	locum_application_received: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the locum: the practice said yes, the replacement is confirmed. */
	locum_application_accepted: define({ topic: "locum", params: z.strictObject(replacement) }),
	locum_application_declined: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To those who applied or were asked: someone else has it. */
	locum_mission_filled: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the same people: the practice no longer offers it. */
	locum_mission_withdrawn: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that did not cancel. */
	locum_engagement_cancelled: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To both sides of a confirmed replacement: the student's licence no longer covers it. */
	locum_licence_ended: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the locum: a practice asks them directly. */
	locum_proposal_received: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the practice: the locum it asked said yes, the replacement is confirmed. */
	locum_proposal_accepted: define({ topic: "locum", params: z.strictObject(replacement) }),
	locum_proposal_declined: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that did not collect the fees: a statement awaits its answer. */
	locum_statement_sent: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that wrote it. The reason of a disagreement is on the statement's page. */
	locum_statement_accepted: define({ topic: "locum", params: z.strictObject(replacement) }),
	locum_statement_contested: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that owes the money. */
	locum_fee_note_issued: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that did not collect the fees: a correction of an accepted statement to answer. */
	locum_statement_corrected: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that was billed: the note it received is cancelled. */
	locum_credit_note_issued: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** A cancelled replacement had begun: the other side lists the days worked, to be confirmed. */
	locum_worked_days_proposed: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that listed them: the other one confirms. */
	locum_worked_days_agreed: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** Someone wrote: one until the conversation is read, and never a word of the message. */
	locum_message: define({ topic: "locum", params: z.strictObject({ sender: publicName }) }),
	/** The practitioner's own calendar has not answered for a day. */
	calendar_sync_failed: define({ topic: "bookings", params: z.strictObject({}) }),
	/** The access to their Google or Microsoft account is over: they must give it again. */
	calendar_sync_reconnect: define({ topic: "bookings", params: z.strictObject({}) }),
	/** To the locum: a contract to read and sign; also a new version of it. */
	locum_contract_proposed: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the practice: the locum completed their details, so there is a new version to sign. */
	locum_contract_completed: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the practice: the locum asks for a change. What they ask is on the page only. */
	locum_contract_change: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the side that has not signed yet: the other one has. */
	locum_contract_partly_signed: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To both sides: the contract is signed and can be downloaded. */
	locum_contract_signed: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To a side that has not said it sent the contract to its council. */
	locum_contract_council: define({ topic: "locum", params: z.strictObject(replacement) }),
	/** To the practice: someone answered one of its openings. Not who, nor to which. */
	opening_answer_received: define({ topic: "locum", params: z.strictObject({}) }),
	/** To who answered: the practice accepts the contact, the page shows its address. */
	opening_answer_accepted: define({ topic: "locum", params: z.strictObject({}) }),
	opening_answer_declined: define({ topic: "locum", params: z.strictObject({}) }),
	/** To those whose answer was waiting: the opening is filled or withdrawn. */
	opening_closed: define({ topic: "locum", params: z.strictObject({}) }),
	/** To the practice: an opening stops being shown in a week unless confirmed. */
	opening_expiring: define({ topic: "locum", params: z.strictObject({}) }),
	/** A colleague wrote: one until the conversation is read, and never a word of the message. */
	message_received: define({ topic: "messages", params: z.strictObject({ sender: publicName }) }),
	/** The first message of a colleague, to accept or decline. */
	message_request: define({ topic: "messages", params: z.strictObject({ sender: publicName }) }),
	/** To who wrote first: both may write from now on. A refusal is never told. */
	message_request_accepted: define({
		topic: "messages",
		params: z.strictObject({ sender: publicName }),
	}),
	/** The phone assistant took a message. Who called and why are on the page only. */
	voice_message: define({ topic: "bookings", params: z.strictObject({}) }),
	voice_home_visit: define({ topic: "bookings", params: z.strictObject({}) }),
} as const;

export type NotificationKind = keyof typeof NOTIFICATION_KINDS;
export type NotificationParams<Kind extends NotificationKind> = z.infer<
	(typeof NOTIFICATION_KINDS)[Kind]["params"]
>;

export function isNotificationKind(value: string): value is NotificationKind {
	return Object.hasOwn(NOTIFICATION_KINDS, value);
}

/** Topics the settings offer: none that a module switched off would never send about. */
export function offeredTopics(): NotificationTopic[] {
	const offered: Partial<Record<NotificationTopic, boolean>> = {
		patient_messages: patientMessagesEnabled(),
		locum: locumEnabled() || openingsEnabled(),
		messages: messagingEnabled(),
	};
	return NOTIFICATION_TOPICS.filter((topic) => offered[topic] ?? true);
}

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
	// Nothing else tells the practice, and a patient may be waiting for the answer.
	patient_messages: { email: true, push: true },
	account: { email: false, push: true },
	locum: { email: true, push: true },
	messages: { email: true, push: true },
};

/** A page of the practitioner space, without locale prefix (same rule as the database's check). */
const PRO_PATH = /^\/pro(?:\/[A-Za-z0-9_-]+)+(?:\?[A-Za-z0-9_=&-]+)?$/;

export function isNotificationPath(path: string): boolean {
	return PRO_PATH.test(path);
}

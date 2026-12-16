import type { DayHalf } from "@apercura/core/booking";
import type { IsoWeekday } from "@apercura/core/time";

/** State of the booking panel, kept while it is closed so a patient finds their step again. */

export interface PatientDetails {
	firstName: string;
	lastName: string;
	email: string;
	phone: string;
	/** "yes" (first visit), "no", or "" when not answered or not asked. */
	firstVisit: "" | "yes" | "no";
	/** Home visits: street address (number, street, floor, door code). */
	address: string;
	/** "Remind me by text message", a box only the patient ticks. */
	smsReminder: boolean;
}

export interface HeldSlot {
	holdId: string;
	holdToken: string;
	expiresAt: Date;
	/** Client clock of the last code email, for the 60 s resend cooldown. */
	sentAt: number;
}

export interface BookingResult {
	status: "confirmed" | "pending";
	appointmentId: string;
	startsAt: Date;
	pendingUntil: Date | null;
}

/** What suits a person who asks to be told of an earlier slot. */
export interface WaitlistDetails {
	email: string;
	/** Local day `YYYY-MM-DD`, or null while not chosen. */
	lastDate: string | null;
	weekdays: readonly IsoWeekday[];
	dayHalves: readonly DayHalf[];
}

/** An entry of the waiting list whose code is on its way. */
export interface WaitlistRequest {
	token: string;
	/** Client clock of the last code email. */
	sentAt: number;
}

export type Step =
	| "reason"
	| "slot"
	| "details"
	| "code"
	| "done"
	| "taken"
	| "waitlist"
	| "waitlistCode"
	| "waitlistDone";

export interface BookingState {
	step: Step;
	calendarId: string | null;
	typeId: string | null;
	/** Home visits: INSEE code of the patient's commune, chosen with the reason. */
	communeCode: string | null;
	slotMs: number | null;
	details: PatientDetails;
	hold: HeldSlot | null;
	result: BookingResult | null;
	alternatives: Date[];
	/** A short message carried to the next step ("New time: …"). */
	notice: string | null;
	waitlist: WaitlistDetails;
	waitlistRequest: WaitlistRequest | null;
}

export const EMPTY_DETAILS: PatientDetails = {
	firstName: "",
	lastName: "",
	email: "",
	phone: "",
	firstVisit: "",
	address: "",
	smsReminder: false,
};

/** Every day and both halves suit until the person says otherwise. */
export const EMPTY_WAITLIST: WaitlistDetails = {
	email: "",
	lastDate: null,
	weekdays: [1, 2, 3, 4, 5, 6, 7],
	dayHalves: ["morning", "afternoon"],
};

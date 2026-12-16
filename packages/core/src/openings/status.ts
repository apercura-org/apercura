import { HOUR_MS } from "../time";

const DAY_MS = 24 * HOUR_MS;

/*
 * Life of an opening and of the answers to it. An opening that nobody confirms stops being shown:
 * "expired" is never stored, every read derives it from the last confirmation.
 */

export const OPENING_STATUSES = ["draft", "published", "filled", "withdrawn"] as const;
export type StoredOpeningStatus = (typeof OPENING_STATUSES)[number];
export type OpeningStatus = StoredOpeningStatus | "expired";

export const ANSWER_STATUSES = ["pending", "accepted", "declined", "withdrawn", "closed"] as const;
export type AnswerStatus = (typeof ANSWER_STATUSES)[number];

/** How long an opening is shown after the practice last said it still stands. */
export const OPENING_VALID_DAYS = 90;
/** How long before its end the practice is told. */
export const OPENING_REMINDER_DAYS = 7;
/** Openings one practice may have on show at once. */
export const MAX_LIVE_OPENINGS = 10;
/** How long both sides keep each other's e-mail address once the opening is over. */
const CONTACTS_DAYS_AFTER_END = 30;

/** The instant an opening stops being shown, unless it is confirmed before. */
export const openingExpiry = (confirmedAt: number): number =>
	confirmedAt + OPENING_VALID_DAYS * DAY_MS;

/** The status to act on and to print. */
export function openingStatusAt(
	opening: { status: StoredOpeningStatus; confirmedAt: number | null },
	nowMs: number,
): OpeningStatus {
	return opening.status === "published" &&
		opening.confirmedAt !== null &&
		openingExpiry(opening.confirmedAt) <= nowMs
		? "expired"
		: opening.status;
}

/** `confirm` says the opening still stands, also after it expired. */
export type OpeningEvent = "edit" | "publish" | "confirm" | "fill" | "withdraw";

const OPENING_TRANSITIONS: Record<
	OpeningEvent,
	{ from: readonly OpeningStatus[]; to: StoredOpeningStatus | null }
> = {
	edit: { from: ["draft", "published", "expired"], to: null },
	publish: { from: ["draft"], to: "published" },
	confirm: { from: ["published", "expired"], to: "published" },
	fill: { from: ["published", "expired"], to: "filled" },
	withdraw: { from: ["draft", "published", "expired"], to: "withdrawn" },
};

/** The status to store after an event, or null when the opening does not allow it. */
export function openingAfter(
	status: OpeningStatus,
	event: OpeningEvent,
): StoredOpeningStatus | null {
	const { from, to } = OPENING_TRANSITIONS[event];
	if (!from.includes(status)) return null;
	return to ?? (status === "expired" ? "published" : status);
}

/**
 * Whether the two sides may read each other's e-mail address: once the practice accepted the
 * contact, until some time after the opening is over.
 */
export function answerContactsVisible(
	answer: { status: AnswerStatus },
	opening: { status: StoredOpeningStatus; confirmedAt: number | null; endedAt: number | null },
	nowMs: number,
): boolean {
	if (answer.status !== "accepted") return false;
	const end =
		opening.endedAt ?? (opening.confirmedAt === null ? null : openingExpiry(opening.confirmedAt));
	return end !== null && nowMs < end + CONTACTS_DAYS_AFTER_END * DAY_MS;
}

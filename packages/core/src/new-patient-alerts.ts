/**
 * The rules of the alerts "tell me when a practitioner nearby takes new patients". Pure: the form,
 * the service, the scheduled job and the texts read the same numbers.
 */
import { ownerStatesNewPatients } from "./new-patients";
import { isFrEstablishmentListingSlug, isListingSlug } from "./taxonomy";

/** The distances a person may choose, in kilometres, as the crow flies. */
export const NEW_PATIENT_ALERT_RADII = [10, 20, 50] as const;
export type NewPatientAlertRadius = (typeof NEW_PATIENT_ALERT_RADII)[number];
export const NEW_PATIENT_ALERT_DEFAULT_RADIUS: NewPatientAlertRadius = 20;

/**
 * Days an alert lives without being confirmed again: never more than six months (the shortest six
 * months of a year have 181 days).
 */
export const NEW_PATIENT_ALERT_DAYS = 180;
/** Days before its end that the person is offered, once, to go on. */
export const NEW_PATIENT_ALERT_RENEWAL_DAYS = 14;
/** Days during which a page already told of is not told of again, however often it changes. */
export const NEW_PATIENT_ALERT_REPEAT_DAYS = 60;
/** Alerts one address may have at once. */
export const NEW_PATIENT_ALERTS_PER_ADDRESS = 5;

const DAY_MS = 86_400_000;

/** The time between two messages to one address. */
export const NEW_PATIENT_ALERT_MESSAGE_GAP_MS = DAY_MS;
/** How long an address never confirmed is kept. */
export const NEW_PATIENT_ALERT_UNCONFIRMED_MS = DAY_MS;

/** The instant an alert confirmed at `confirmedMs` ends and is erased. */
export const newPatientAlertEnd = (confirmedMs: number): number =>
	confirmedMs + NEW_PATIENT_ALERT_DAYS * DAY_MS;

/** An alert confirmed at this instant or before is over at `nowMs`. */
export const newPatientAlertOverSince = (nowMs: number): number =>
	nowMs - NEW_PATIENT_ALERT_DAYS * DAY_MS;

/** One confirmed at this instant or before ends soon: the person is offered to go on. */
export const newPatientAlertRenewalSince = (nowMs: number): number =>
	nowMs - (NEW_PATIENT_ALERT_DAYS - NEW_PATIENT_ALERT_RENEWAL_DAYS) * DAY_MS;

/**
 * Whether the practitioners of a listing can be waited for: France's, the only market of the
 * alerts, whose owners state themselves whether they take new patients. An establishment states
 * nothing of the kind.
 */
export const hasNewPatientAlerts = (listingSlug: string): boolean =>
	isListingSlug(listingSlug) &&
	!isFrEstablishmentListingSlug(listingSlug) &&
	ownerStatesNewPatients("FR", listingSlug);

/** Below this number, a practitioner is not told that anybody asked: a few people could be known. */
const FEWEST_TOLD = 5;

/**
 * How many people asked near a practitioner, as their own page may say it: from 5 on, rounded
 * down to a multiple of 5, so that one more or one less is never seen.
 */
export const peopleAskingRounded = (people: number): number | null =>
	people < FEWEST_TOLD ? null : Math.floor(people / 5) * 5;

/** One statement found for one alert. */
export type FoundOpening = {
	alertId: string;
	practitionerId: number;
	/** Distance from the place asked to the practitioner's, in metres. */
	meters: number;
};

/**
 * What one message says: for each alert, in the order given, the pages found, nearest first. A
 * page two alerts or two of its places match is told once, under the first alert that finds it.
 */
export function groupOpenings<T extends FoundOpening>(
	alertIds: readonly string[],
	found: readonly T[],
): { alertId: string; pages: T[] }[] {
	const told = new Set<number>();
	return alertIds.flatMap((alertId) => {
		const pages: T[] = [];
		const nearest = found
			.filter((opening) => opening.alertId === alertId)
			.sort((a, b) => a.meters - b.meters || a.practitionerId - b.practitionerId);
		for (const opening of nearest) {
			if (told.has(opening.practitionerId)) continue;
			told.add(opening.practitionerId);
			pages.push(opening);
		}
		return pages.length > 0 ? [{ alertId, pages }] : [];
	});
}

/**
 * Whether a place takes new patients, as the owner of its page states it. Pure: the editor, the
 * service, the public pages, the search and the scheduled job read the same rules.
 *
 * A dated fact, never a ranking. It is not the booking agenda's setting of the same name, which
 * only says who may take an appointment online.
 */
import { type CareKind, type CareMarket, careKindsOfListing } from "./taxonomy/care-kinds";

export const NEW_PATIENTS_STATUSES = ["open", "waiting_list", "closed"] as const;
export type NewPatientsStatus = (typeof NEW_PATIENTS_STATUSES)[number];

/** Days a statement is shown without being confirmed: a full list fills, or empties, in weeks. */
export const NEW_PATIENTS_SHOWN_DAYS = 90;
/** Days before it goes that its owner is told so, once. */
export const NEW_PATIENTS_REMINDER_DAYS = 14;

const DAY_MS = 86_400_000;

/** The instant a statement confirmed at `confirmedMs` stops being shown. */
export const newPatientsShownUntil = (confirmedMs: number): number =>
	confirmedMs + NEW_PATIENTS_SHOWN_DAYS * DAY_MS;

/** A statement confirmed at this instant or before is no longer shown at `nowMs`. */
export const newPatientsShownSince = (nowMs: number): number =>
	nowMs - NEW_PATIENTS_SHOWN_DAYS * DAY_MS;

/** One confirmed at this instant or before is about to go: its owner is told. */
export const newPatientsDueSince = (nowMs: number): number =>
	nowMs - (NEW_PATIENTS_SHOWN_DAYS - NEW_PATIENTS_REMINDER_DAYS) * DAY_MS;

/** Places people walk into, are admitted to or move into: they hold no list of patients. */
const WITHOUT_PATIENT_LIST: ReadonlySet<CareKind> = new Set<CareKind>([
	"pharmacy",
	"hospital",
	"nursing-home",
	"hospice",
	"urgent-care",
]);
const LISTINGS_WITHOUT_PATIENT_LIST: ReadonlySet<string> = new Set([
	"laboratoire",
	"parafarmacie",
	"soins-non-programmes",
]);

/**
 * Markets whose public source already says, doctor by doctor, whether new patients are taken
 * (Slovenia's lists of the health insurer): theirs is the fact printed, and no owner states a
 * second one beside it.
 */
export const publishesNewPatients = (country: string): boolean => country === "SI";

/** Whether "takes new patients" means something for a listing; a page without one is a person's. */
export function holdsPatientList(country: string, listingSlug: string | null): boolean {
	if (!listingSlug) return true;
	return (
		!LISTINGS_WITHOUT_PATIENT_LIST.has(listingSlug) &&
		!careKindsOfListing(listingSlug, country as CareMarket).some((kind) =>
			WITHOUT_PATIENT_LIST.has(kind),
		)
	);
}

/** Whether the owner of a page states it themselves. */
export const ownerStatesNewPatients = (country: string, listingSlug: string | null): boolean =>
	!publishesNewPatients(country) && holdsPatientList(country, listingSlug);

/**
 * France's general practitioners also say whether they take new patients as their family doctor
 * (médecin traitant), which is what a patient without one looks for.
 */
export const statesFamilyDoctor = (country: string, listingSlug: string | null): boolean =>
	country === "FR" && listingSlug === "medecin-generaliste";

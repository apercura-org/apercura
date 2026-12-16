import { type LocalDate, localToInstant, parseLocalDate } from "../time";
import { addDays, type LocumDay, sortDays } from "./days";

/*
 * Handing a practice over to the person who replaces: the window of their access to the agenda, the
 * days to print on the public page, and the check that keeps codes and passwords out of the notes.
 */

/** Days the practice may add before and after a replacement, to prepare it and to close it. */
export const MAX_ACCESS_MARGIN_DAYS = 7;

/**
 * The window of a temporary access: from the start of the first day to the end of the last one at
 * the practice, with `marginDays` more on each side. Half-open: closed at `expiresAt`.
 */
export function accessWindow(engagement: {
	startsOn: LocalDate;
	endsOn: LocalDate;
	timeZone: string;
	marginDays: number;
}): { startsAt: Date; expiresAt: Date } {
	const { startsOn, endsOn, timeZone, marginDays } = engagement;
	const midnight = (date: LocalDate) => new Date(localToInstant(parseLocalDate(date), 0, timeZone));
	return {
		startsAt: midnight(addDays(startsOn, -marginDays)),
		expiresAt: midnight(addDays(endsOn, marginDays + 1)),
	};
}

/**
 * The whole days of a replacement as runs of consecutive dates. A half-day is left out: an absence
 * is printed in whole days, and the practitioner is there for the other half.
 */
export function wholeDayRuns(
	days: readonly LocumDay[],
): { startsOn: LocalDate; endsOn: LocalDate }[] {
	const runs: { startsOn: LocalDate; endsOn: LocalDate }[] = [];
	for (const { date } of sortDays(days.filter((day) => day.part === "full"))) {
		const last = runs.at(-1);
		if (last && addDays(last.endsOn, 1) === date) last.endsOn = date;
		else runs.push({ startsOn: date, endsOn: date });
	}
	return runs;
}

/** Longest texts of a handover sheet, printed next to the fields. */
export const HANDOVER_LIMITS = { text: 1000, contacts: 10, role: 80 } as const;

/** Words that announce a secret, in the languages of the practitioner space. */
const SECRET_WORDS = [
	"codes?",
	"digicodes?",
	"mots? de passe",
	"mdp",
	"pass ?words?",
	"passcodes?",
	"pins?",
	"passwort",
	"passwörter",
	"kennwort",
	"pincode",
	"c[oó]digos?",
	"contrase[nñ]as?",
	"claves?",
	"codic[ei]",
].join("|");

/**
 * Numbers next to such a word that open nothing: a postcode, a billing code, then a French phone
 * number ("ask for the code at…"), a time and a date ("codes handed over at 8 h 30").
 */
const HARMLESS = [
	/(?<![\p{L}\d])(?:codes? (?:postal|postaux|ccam|ngap|insee)|post ?codes?|c[oó]digos? postal(?:es)?|codic[ei] postal[ei])(?!\p{L})/giu,
	/(?<!\d)(?:\+33 ?|0033 ?|0)[1-9](?:[ .-]?\d{2}){4}(?!\d)/gu,
	/(?<!\d)\d{1,2} ?(?:h|:) ?(?:\d{2})?(?![\p{L}\d])/giu,
	/(?<!\d)\d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?|\.?(?:er)? \p{L}+ 20\d{2})(?!\d)/gu,
];

/** The word, then within a few words of the same sentence three digits ("4512", "12-34", "45B1"). */
const NUMBER_AFTER_WORD = new RegExp(
	`(?<![\\p{L}\\d])(?:${SECRET_WORDS})(?![\\p{L}\\d])[^.;!?\\n]{0,30}?\\d(?:[ -]?\\p{L}?[ -]?\\d){2}`,
	"iu",
);
/** "mot de passe : soleil": a password needs no digit. */
const VALUE_AFTER_PASSWORD =
	/(?<![\p{L}\d])(?:mots? de passe|mdp|pass ?words?|passwort|kennwort|contrase[nñ]as?)\s*[:=]\s*\S/iu;

/**
 * Whether a text obviously holds a code or a password. It catches the careless note ("code 4512B"),
 * not someone who means to get around it: the form says why, and where to give it instead.
 */
export function holdsSecret(text: string): boolean {
	const checked = HARMLESS.reduce((rest, pattern) => rest.replace(pattern, " "), text);
	return NUMBER_AFTER_WORD.test(checked) || VALUE_AFTER_PASSWORD.test(checked);
}

import {
	computeRetrocession,
	FULL_SHARE_BPS,
	type Retrocession,
	type RetrocessionSplit,
} from "../retrocession";
import { hasValidLuhnChecksum } from "../rpps";
import type { LocalDate } from "../time";
import { daysSpan, type LocumDay, sortDays } from "./days";
import type { LocumProfession } from "./professions";

/*
 * The statement of an engagement: what was collected on each worked day, and who then owes the
 * other how much. Amounts only, in cents: no patient and no act, ever.
 */

/** The two sides of an engagement. */
export type LocumParty = "locum" | "practice";

export const LOCUM_PARTIES = ["locum", "practice"] as const satisfies readonly LocumParty[];

export function otherParty(party: LocumParty): LocumParty {
	return party === "locum" ? "practice" : "locum";
}

/**
 * Who collects the fees in the model contract of each profession's Ordre. A suggestion only: the
 * parties choose. Null for midwives, whose Ordre publishes a model of each kind.
 */
export const USUAL_COLLECTOR: Readonly<Record<LocumProfession, LocumParty | null>> = {
	"10": "locum",
	"40": "practice",
	"50": null,
	"60": "practice",
	"70": "practice",
};

/**
 * Fees paid to one beneficiary over a year are declared (DAS2) by the person who pays them once
 * they exceed EUR 2,400: BOI-BIC-DECLA-30-70-20, § 140, for the sums paid since 2024.
 */
export const DAS2_THRESHOLD_CENTS = 240_000;

/**
 * Largest amount of one day, fees or travel allowances: EUR 50,000, far above any day of care. A
 * full engagement then stays within `RETROCESSION_LIMITS`.
 */
export const STATEMENT_DAY_MAX_CENTS = 5_000_000;

/** One worked day: the total collected, travel allowances apart. */
export interface StatementDay extends LocumDay {
	feesCents: number;
	travelCents: number;
}

export interface StatementTerms {
	/** Who received the patients' payments, and so holds the total. */
	collectedBy: LocumParty;
	/** Share of the fees that goes to the locum; null when only a daily amount was agreed. */
	locumShareBps: number | null;
	/** Share of the travel allowances that goes to the locum; null when there are none. */
	travelShareBps: number | null;
	/** Amount guaranteed to the locum for a full day; half of it for half a day. */
	dailyMinimumCents: number | null;
}

export interface Settlement {
	fees: RetrocessionSplit;
	travel: RetrocessionSplit | null;
	/** What the guaranteed daily amount adds to the locum's share. */
	topUpCents: number;
	total: RetrocessionSplit;
	/** What the party who collected owes the other, or the reverse; null when it is nothing. */
	due: { cents: number; from: LocumParty; to: LocumParty } | null;
}

/**
 * What the guaranteed daily amount adds to the locum's share of the fees. The guarantee holds day
 * by day: a good day never makes up for a poor one. Like every share, the amount is rounded
 * once, on the period: the days are compared in ten-thousandths of a cent.
 */
function topUp(days: readonly StatementDay[], terms: StatementTerms): number {
	const minimum = terms.dailyMinimumCents;
	if (minimum === null) return 0;
	const bps = terms.locumShareBps ?? 0;
	let share = 0;
	let guaranteed = 0;
	for (const day of days) {
		const own = day.feesCents * bps;
		const least = minimum * (day.part === "full" ? FULL_SHARE_BPS : FULL_SHARE_BPS / 2);
		share += own;
		guaranteed += Math.max(own, least);
	}
	const round = (value: number) => Math.floor((value + FULL_SHARE_BPS / 2) / FULL_SHARE_BPS);
	return round(guaranteed) - round(share);
}

/** The fee split of the worked days (`computeRetrocession`), read as a debt between the parties. */
export function settleStatement(days: readonly StatementDay[], terms: StatementTerms): Settlement {
	const travelCents = days.reduce((sum, day) => sum + day.travelCents, 0);
	if (travelCents > 0 && terms.travelShareBps === null) {
		throw new RangeError("travel allowances need a share");
	}
	const topUpCents = topUp(days, terms);
	const split: Retrocession = computeRetrocession({
		feeLinesCents: days.map((day) => day.feesCents),
		locumShareBps: terms.locumShareBps ?? 0,
		...(travelCents > 0
			? { travel: { totalCents: travelCents, locumShareBps: terms.travelShareBps ?? 0 } }
			: {}),
		...(topUpCents > 0 ? { daily: { amountCents: topUpCents, days: 1, paidTo: "locum" } } : {}),
	});
	const owed = terms.collectedBy === "locum" ? split.total.ownerCents : split.total.locumCents;
	const [from, to] =
		owed >= 0
			? [terms.collectedBy, otherParty(terms.collectedBy)]
			: [otherParty(terms.collectedBy), terms.collectedBy];
	return {
		fees: split.fees,
		travel: split.travel,
		topUpCents,
		total: split.total,
		due: owed === 0 ? null : { cents: Math.abs(owed), from, to },
	};
}

/** What a statement covers: the whole engagement, or one of its months. */
export interface StatementPeriod {
	/** `YYYY-MM`, or null for the whole engagement. */
	month: string | null;
	from: LocalDate;
	to: LocalDate;
}

/** The span of the days of `month`, or of all of them; null when there is none. */
export function statementPeriod(
	days: readonly LocumDay[],
	month: string | null,
): StatementPeriod | null {
	const own = month ? days.filter((day) => day.date.startsWith(month)) : days;
	if (own.length === 0) return null;
	const { startsOn, endsOn } = daysSpan(own);
	return { month, from: startsOn, to: endsOn };
}

/**
 * The periods an engagement can be settled by: all of it, then each month it has days in when it
 * has several. A period starts and ends on days of the engagement. None without a day: nothing
 * was worked before it was cancelled.
 */
export function statementPeriods(days: readonly LocumDay[]): StatementPeriod[] {
	const months = [...new Set(sortDays(days).map((day) => day.date.slice(0, 7)))];
	return [null, ...(months.length > 1 ? months : [])].flatMap(
		(month) => statementPeriod(days, month) ?? [],
	);
}

export const STATEMENT_STATUSES = ["draft", "sent", "contested", "accepted", "superseded"] as const;
export type StatementStatus = (typeof STATEMENT_STATUSES)[number];

/**
 * `revise` takes back a statement that was sent, or reworks a contested one. `accepted` is final:
 * only the acceptance of a correction, a statement of its own, ends it (`supersede`).
 */
export type StatementEvent = "edit" | "send" | "revise" | "accept" | "contest" | "supersede";

const TRANSITIONS: Record<
	StatementEvent,
	{ from: readonly StatementStatus[]; to: StatementStatus }
> = {
	edit: { from: ["draft"], to: "draft" },
	send: { from: ["draft"], to: "sent" },
	revise: { from: ["sent", "contested"], to: "draft" },
	accept: { from: ["sent"], to: "accepted" },
	contest: { from: ["sent"], to: "contested" },
	supersede: { from: ["accepted"], to: "superseded" },
};

/** The status an event leads to, or null when the statement does not allow it. */
export function statementAfter(
	status: StatementStatus,
	event: StatementEvent,
): StatementStatus | null {
	const transition = TRANSITIONS[event];
	return transition.from.includes(status) ? transition.to : null;
}

/** A French business number (SIREN): nine digits, the last one a Luhn check digit. */
export function isValidSiren(value: string): boolean {
	return /^\d{9}$/.test(value) && hasValidLuhnChecksum(value);
}

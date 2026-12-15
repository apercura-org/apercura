/**
 * The fee split of a locum period ("rétrocession d'honoraires"): what the locum keeps and what
 * the practice owner keeps. Pure and free of any locale: the public calculator, a statement and
 * an invoice read the same figures.
 *
 * Money is integer cents and a percentage is basis points (65 % is 6,500). A share is rounded
 * once, on the total of the period and never line by line, half a cent going up; the other party
 * gets the rest of the total. The two shares therefore always add up to the total, to the cent.
 */

/** 100 % in basis points. */
export const FULL_SHARE_BPS = 10_000;

export const RETROCESSION_LIMITS = {
	/** EUR 10 million a line: far above any period, and every sum stays a safe integer. */
	amountCents: 1_000_000_000,
	/** Days of one period, and so daily lines. */
	days: 366,
} as const;

export type RetrocessionParty = "locum" | "owner";

/** A total and the share of each party: `locumCents + ownerCents === totalCents`. */
export interface RetrocessionSplit {
	totalCents: number;
	locumCents: number;
	ownerCents: number;
}

export interface RetrocessionInput {
	/** Fees for the locum's care: one total for the period, or one line per day. */
	feeLinesCents: readonly number[];
	/** Share of the fees the contract gives the locum, in basis points. */
	locumShareBps: number;
	/** Travel allowances, counted apart: many contracts leave them to the locum in full. */
	travel?: { totalCents: number; locumShareBps: number };
	/** A fixed amount per day one party pays the other, whatever the fees. */
	daily?: { amountCents: number; days: number; paidTo: RetrocessionParty };
}

export interface Retrocession {
	fees: RetrocessionSplit;
	travel: RetrocessionSplit | null;
	/** What moves from one party to the other: no part of the fees, so no part of the total. */
	daily: { totalCents: number; paidTo: RetrocessionParty } | null;
	/**
	 * Fees and travel allowances with the fixed daily amount moved. A party's amount is negative
	 * when the fixed amount it pays exceeds its shares: it then owes the difference.
	 */
	total: RetrocessionSplit;
}

function assertWhole(value: number, max: number, name: string): void {
	if (!Number.isInteger(value) || value < 0 || value > max) {
		throw new RangeError(`${name} must be a whole number from 0 to ${max}`);
	}
}

/** Splits a total: the locum's share rounded half up to the cent, the rest to the owner. */
export function splitFees(totalCents: number, locumShareBps: number): RetrocessionSplit {
	assertWhole(totalCents, Number.MAX_SAFE_INTEGER, "totalCents");
	assertWhole(locumShareBps, FULL_SHARE_BPS, "locumShareBps");
	// BigInt: a long period's total times the basis points may leave the safe integers.
	const full = BigInt(FULL_SHARE_BPS);
	const locumCents = Number((BigInt(totalCents) * BigInt(locumShareBps) + full / BigInt(2)) / full);
	return { totalCents, locumCents, ownerCents: totalCents - locumCents };
}

/** The split of a locum period. Throws a `RangeError` on an input out of `RETROCESSION_LIMITS`. */
export function computeRetrocession(input: RetrocessionInput): Retrocession {
	if (input.feeLinesCents.length > RETROCESSION_LIMITS.days) {
		throw new RangeError(`at most ${RETROCESSION_LIMITS.days} fee lines`);
	}
	for (const line of input.feeLinesCents) {
		assertWhole(line, RETROCESSION_LIMITS.amountCents, "feeLinesCents");
	}
	const fees = splitFees(
		input.feeLinesCents.reduce((sum, line) => sum + line, 0),
		input.locumShareBps,
	);
	let travel: RetrocessionSplit | null = null;
	if (input.travel) {
		assertWhole(input.travel.totalCents, RETROCESSION_LIMITS.amountCents, "travel.totalCents");
		travel = splitFees(input.travel.totalCents, input.travel.locumShareBps);
	}
	let daily: Retrocession["daily"] = null;
	if (input.daily) {
		assertWhole(input.daily.amountCents, RETROCESSION_LIMITS.amountCents, "daily.amountCents");
		assertWhole(input.daily.days, RETROCESSION_LIMITS.days, "daily.days");
		daily = {
			totalCents: input.daily.amountCents * input.daily.days,
			paidTo: input.daily.paidTo,
		};
	}
	const toLocum = daily ? (daily.paidTo === "locum" ? daily.totalCents : -daily.totalCents) : 0;
	return {
		fees,
		travel,
		daily,
		total: {
			totalCents: fees.totalCents + (travel?.totalCents ?? 0),
			locumCents: fees.locumCents + (travel?.locumCents ?? 0) + toLocum,
			ownerCents: fees.ownerCents + (travel?.ownerCents ?? 0) - toLocum,
		},
	};
}

export type ParsedNumber =
	| { ok: true; value: number }
	| { ok: false; reason: "empty" | "invalid" | "too_large" };

/** Digits, whole or in groups of three set apart by spaces, then at most two decimals. */
const DECIMAL = /^(\d+|\d{1,3}(?: \d{3})+)(?:[.,](\d{1,2}))?$/;

/**
 * Reads a number of at most two decimals as hundredths. The comma and the point are both the
 * decimal mark, never a thousands separator (a space of any kind is one): "1.234" is refused
 * rather than read as 1.23 or 1,234.
 */
function parseHundredths(text: string, unit: string, max: number): ParsedNumber {
	const plain = text.replace(/\s+/g, " ").trim();
	if (plain === "") return { ok: false, reason: "empty" };
	const figures = plain.endsWith(unit) ? plain.slice(0, -unit.length).trimEnd() : plain;
	const match = DECIMAL.exec(figures);
	if (!match) return { ok: false, reason: "invalid" };
	const value =
		Number(match[1]?.replaceAll(" ", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
	return value > max ? { ok: false, reason: "too_large" } : { ok: true, value };
}

/** An amount in euros as typed ("1 234,56", "1234.5", "80 €"), in cents. */
export function parseAmountCents(text: string): ParsedNumber {
	return parseHundredths(text, "€", RETROCESSION_LIMITS.amountCents);
}

/** A percentage as typed ("65", "72,5", "65 %"), in basis points; over 100 is too large. */
export function parseShareBps(text: string): ParsedNumber {
	return parseHundredths(text, "%", FULL_SHARE_BPS);
}

/** A whole number of days as typed, from 1 to a period's most. */
export function parseDays(text: string): ParsedNumber {
	const plain = text.trim();
	if (plain === "") return { ok: false, reason: "empty" };
	if (!/^\d+$/.test(plain) || Number(plain) === 0) return { ok: false, reason: "invalid" };
	const value = Number(plain);
	return value > RETROCESSION_LIMITS.days
		? { ok: false, reason: "too_large" }
		: { ok: true, value };
}

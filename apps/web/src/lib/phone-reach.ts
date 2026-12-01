import type { PractitionerPayload } from "~/server/queries/types";
import { siteViews } from "./practitioner-view";

/*
 * Whether a text may promise a phone number. A page, a listing, a search or a market's home says
 * "call" only where the numbers are there: no page in Slovenia, Croatia or Lithuania has one, in
 * Estonia and Latvia only pharmacies do, and most Czech chain pharmacies have none (#284). The
 * texts read the measured share of pages with a phone, never a list of countries, so a market
 * whose source starts publishing numbers says "call" after its next import.
 */

/** How many of a set of pages show a phone: most of them, some of them, or (next to) none. */
export type PhoneReach = "most" | "some" | "none";

/** From this share of pages with a phone on, a text says "call" as the way to reach a place. */
export const PHONE_MOST_SHARE = 0.5;

/** From this share on, a text says "call where a number is given"; below it, nothing of phones. */
export const PHONE_SOME_SHARE = 0.05;

/** How many pages with a phone, of how many. */
export type PhoneCount = { pages: number; withPhone: number };

/**
 * A kind of place holding at least this share of a market's pages, with (next to) no phone, keeps
 * the market from saying "call" as the way: Latvia's hospitals and GP practices, beside its
 * pharmacies, which all have one.
 */
export const PHONE_KIND_SHARE = 0.1;

/** The reach of a count of pages: none for an empty set, which promises nothing. */
export function phoneReach({ pages, withPhone }: PhoneCount): PhoneReach {
	if (pages <= 0) return "none";
	const share = withPhone / pages;
	if (share >= PHONE_MOST_SHARE) return "most";
	if (share >= PHONE_SOME_SHARE) return "some";
	return "none";
}

/**
 * The reach of a market's pages, from their count in all and by listing: most only when no large
 * kind of place is left without phones. Two thirds of France's pages and of Latvia's have a phone,
 * but France's lack one here and there in every specialty, where Latvia's hospitals and GP
 * practices have none at all: France's home says "call", Latvia's says "call where a number is
 * given".
 */
export function marketPhoneReach(coverage: PhoneCount & { listings: Record<string, PhoneCount> }) {
	const reach = phoneReach(coverage);
	if (reach !== "most") return reach;
	const silentKind = Object.values(coverage.listings).some(
		(listing) =>
			listing.pages >= coverage.pages * PHONE_KIND_SHARE && phoneReach(listing) === "none",
	);
	return silentKind ? "some" : "most";
}

/**
 * The `phone` argument of the messages that name a phone only when there is one (meta
 * descriptions, the search's line on booking): `yes` or `no`, which the catalogs select on.
 */
export type PhoneArg = "yes" | "no";

export const phoneArg = (shown: boolean): PhoneArg => (shown ? "yes" : "no");

/** `yes` when most of the rows listed show a phone (a listing's or a search's page). */
export function rowsPhoneArg(rows: readonly { phone: string | null }[]): PhoneArg {
	const withPhone = rows.filter((row) => Boolean(row.phone)).length;
	return phoneArg(phoneReach({ pages: rows.length, withPhone }) === "most");
}

/**
 * True when a practitioner's or facility's page shows a phone: one of its places has a number,
 * and its owner has not hidden it (as the page itself decides, `praticien/[slug]/page.tsx`).
 */
export function pageShowsPhone(payload: PractitionerPayload): boolean {
	if (payload.profile && !payload.profile.showPhone) return false;
	return siteViews(payload).some((site) => site.phone !== null);
}

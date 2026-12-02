/**
 * INAMI's community health centres matched against the places the regional lists already give, on
 * a strict match only: the same postcode, the same street and number, and the same name, each
 * compared without case, accents, punctuation or spacing (`streetKey`, `plainText`). A centre
 * that matches one place, which no other centre matches, is that place: it gets no page of its
 * own, and the place's page credits INAMI's list (an activity of its own at the place's site). A
 * centre that matches several places, or a place that several centres match, is ambiguous: it is
 * left out, neither a page nor a credit. Every other centre has a page of its own.
 */
import type { BeIdScheme } from "@apercura/core";
import { plainText } from "./inami";
import type { BeFacility } from "./types";
import { streetKey } from "./wallonia";

/** A place a regional list gives, as a centre may be matched to it. */
export type BeKnownPlace = {
	idScheme: BeIdScheme;
	nationalId: string;
	name: string;
	street: string;
	postcode: string;
	/** Its site, as `directory.sites` keys it. */
	siteSource: string;
	siteKey: string;
};

export type BeCentreMatch = { centre: BeFacility; place: BeKnownPlace };

export type BeCentreMatching = {
	/** Centres no place matches: a page of their own. */
	own: BeFacility[];
	/** Centres that are a place the regional lists give. */
	matched: BeCentreMatch[];
	/** Centres matching several places, or a place other centres match too: left out. */
	ambiguous: BeFacility[];
};

/** The key two places share when they are one: postcode, street and number, name. */
export function placeKey(place: { postcode: string; street: string; name: string }): string {
	return `${place.postcode}|${streetKey(place.street)}|${plainText(place.name)}`;
}

/** Matches the centres against the known places (one place may be given twice: kept once). */
export function matchCentres(
	centres: readonly BeFacility[],
	places: readonly BeKnownPlace[],
): BeCentreMatching {
	const byKey = new Map<string, Map<string, BeKnownPlace>>();
	for (const place of places) {
		const key = placeKey(place);
		const found = byKey.get(key) ?? new Map<string, BeKnownPlace>();
		found.set(`${place.idScheme}:${place.nationalId}`, place);
		byKey.set(key, found);
	}
	const candidates = centres.map((centre) => [...(byKey.get(placeKey(centre))?.values() ?? [])]);
	const claims = new Map<string, number>();
	for (const found of candidates) {
		if (found.length !== 1 || !found[0]) continue;
		const id = `${found[0].idScheme}:${found[0].nationalId}`;
		claims.set(id, (claims.get(id) ?? 0) + 1);
	}
	const matching: BeCentreMatching = { own: [], matched: [], ambiguous: [] };
	centres.forEach((centre, index) => {
		const found = candidates[index] ?? [];
		if (found.length === 0) {
			matching.own.push(centre);
			return;
		}
		const [place] = found;
		if (
			found.length > 1 ||
			!place ||
			(claims.get(`${place.idScheme}:${place.nationalId}`) ?? 0) > 1
		) {
			matching.ambiguous.push(centre);
			return;
		}
		matching.matched.push({ centre, place });
	});
	return matching;
}

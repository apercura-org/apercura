import { slugifyDe } from "@apercura/core";
import type { ChFacility } from "./types";

type Site = ChFacility;

/** A physical site, not its operator: postcode, full street and canton must agree. */
function addressKey(row: Site): string | null {
	if (!row.street || !row.postcode) return null;
	const street = slugifyDe(row.street);
	return street ? [row.cantonCode, row.postcode, street, row.professionCode].join("|") : null;
}

function sameSiteName(a: Site, b: Site): boolean {
	return a.matchKeys.some((key) => key.length >= 4 && b.matchKeys.includes(key));
}

function sameOperator(a: Site, b: Site): boolean {
	return Boolean(
		a.bagOperatorKey && a.bagOperatorKey.length >= 4 && a.bagOperatorKey === b.bagOperatorKey,
	);
}

/** A uniquely named site or operator can grow a qualifier in the next edition. */
function keyContains(left: string, right: string): boolean {
	const contains = (a: string, b: string) => {
		const terms = a.split(" ").filter(Boolean);
		return a.length >= 6 && terms.every((word) => b.split(" ").includes(word));
	};
	return contains(left, right) || contains(right, left);
}

function siteNameContains(a: Site, b: Site): boolean {
	return a.matchKeys.some((x) => b.matchKeys.some((y) => keyContains(x, y)));
}

function operatorContains(a: Site, b: Site): boolean {
	return Boolean(
		a.bagOperatorKey && b.bagOperatorKey && keyContains(a.bagOperatorKey, b.bagOperatorKey),
	);
}

function namesAgree(a: Site, b: Site): boolean {
	if (sameSiteName(a, b)) return true;
	// A renamed location can add or remove words, or reverse their order. Require an actual
	// street number and at least two distinctive shared terms, not just the town or kind.
	if (!/\d/.test(a.street ?? "") || !/\d/.test(b.street ?? "")) return false;
	const words = (key: string) => new Set(key.split(" ").filter((word) => word.length >= 4));
	return a.matchKeys.some((left) =>
		b.matchKeys.some((right) => {
			const x = words(left);
			const y = words(right);
			const shared = [...x].filter((word) => y.has(word)).length;
			return shared >= 2 && shared >= 0.8 * Math.min(x.size, y.size);
		}),
	);
}

/** Short published site codes distinguish otherwise co-located units of one operator. */
function sameSiteCode(a: Site, b: Site, short = false): boolean {
	const codes = (row: Site) =>
		new Set(
			row.name
				.match(short ? /\b[A-Z][A-Z0-9]{1,4}\b/g : /\b[A-Z][A-Z0-9]{2,4}\b/g)
				?.filter(
					(code) => !["AG", "SA", "CH", "GMBH", "SARL", "SAGL"].includes(code.toUpperCase()),
				) ?? [],
		);
	const x = codes(a);
	const y = codes(b);
	return [...x].some((code) => y.has(code));
}

/** Same operator and address also corroborate abbreviations of site names, e.g. Amb. */
function matchingSiteTerms(a: Site, b: Site): boolean {
	const words = (row: Site) =>
		(row.matchKeys[0] ?? "").split(" ").filter((word) => word.length >= 3);
	const left = words(a);
	const right = words(b);
	const shared = left.filter((word) =>
		right.some(
			(other) =>
				word === other ||
				(word.length >= 3 &&
					other.length >= 3 &&
					(word.startsWith(other) || other.startsWith(word))),
		),
	);
	return shared.length >= 2 && new Set(shared).size >= 2;
}

/**
 * A conservative transition from the edition already published. Unchanged keys always win.
 * Match a changed key only to a unique reciprocal site in the complete old and new lists,
 * with the same kind and either the address with corroborating names or the same named
 * operator. A street change with the same unique site name, operator and postcode is
 * also safe. Unrelated operators and ambiguous co-located clinics are NOT silently equated.
 *
 * Return a plan, not a database write. The old identifier remains the canonical key so
 * slug, closure and suppression rules stay attached to it.
 */
export function planBagIdentityTransition(previous: readonly Site[], current: readonly Site[]) {
	const oldKeys = new Set(previous.map((row) => row.nationalId));
	const currentKeys = new Set(current.map((row) => row.nationalId));
	const sameAddress = (a: Site, b: Site) => {
		const key = addressKey(a);
		return key !== null && key === addressKey(b);
	};
	const sameCanton = (a: Site, b: Site) => a.cantonCode === b.cantonCode;
	const sameRegion = (a: Site, b: Site) =>
		sameCanton(a, b) && a.professionCode === b.professionCode;
	const sameTown = (a: Site, b: Site) =>
		a.postcode !== null && a.postcode === b.postcode && sameRegion(a, b);
	const sameStreet = (a: Site, b: Site) =>
		Boolean(
			a.street && b.street && /\d/.test(a.street) && slugifyDe(a.street) === slugifyDe(b.street),
		);
	const streetName = (row: Site) =>
		slugifyDe((row.street ?? "").replace(/\s+\d+[a-z]?(?:[/-]\d+[a-z]?)?$/i, ""));
	const sameStreetName = (a: Site, b: Site) =>
		streetName(a).length >= 5 && streetName(a) === streetName(b);

	const criteria = [
		(a: Site, b: Site) => sameAddress(a, b) && namesAgree(a, b),
		(a: Site, b: Site) => sameAddress(a, b) && sameOperator(a, b) && /\d/.test(a.street ?? ""),
		(a: Site, b: Site) => sameTown(a, b) && sameOperator(a, b) && sameSiteName(a, b),
		// A corrected postcode or a uniquely named site moving within the canton.
		(a: Site, b: Site) =>
			sameRegion(a, b) &&
			sameStreet(a, b) &&
			slugifyDe(a.name) === slugifyDe(b.name) &&
			slugifyDe(a.name).length >= 8,
		(a: Site, b: Site) =>
			sameRegion(a, b) && sameOperator(a, b) && sameSiteName(a, b) && slugifyDe(a.name).length >= 8,
		// Same named site in the same postcode, a corrected house number/operator label.
		(a: Site, b: Site) =>
			sameTown(a, b) &&
			sameStreetName(a, b) &&
			slugifyDe(a.name) === slugifyDe(b.name) &&
			slugifyDe(a.name).length >= 12,
		(a: Site, b: Site) =>
			sameAddress(a, b) &&
			/\d/.test(a.street ?? "") &&
			(siteNameContains(a, b) || operatorContains(a, b)),
		(a: Site, b: Site) =>
			sameRegion(a, b) && sameOperator(a, b) && (namesAgree(a, b) || siteNameContains(a, b)),
		(a: Site, b: Site) => sameTown(a, b) && sameOperator(a, b) && matchingSiteTerms(a, b),
		// The hospital operator's classification can change: exact physical address and a
		// matching operator/site name must still corroborate the same site.
		(a: Site, b: Site) =>
			sameCanton(a, b) &&
			a.postcode === b.postcode &&
			sameStreet(a, b) &&
			(sameOperator(a, b) || operatorContains(a, b)),

		(a: Site, b: Site) =>
			sameAddress(a, b) &&
			/\d/.test(a.street ?? "") &&
			(matchingSiteTerms(a, b) || sameSiteCode(a, b)),
		(a: Site, b: Site) => sameTown(a, b) && sameStreetName(a, b) && matchingSiteTerms(a, b),
		(a: Site, b: Site) =>
			sameCanton(a, b) &&
			a.postcode === b.postcode &&
			Boolean(a.street && b.street && slugifyDe(a.street) === slugifyDe(b.street)) &&
			operatorContains(a, b) &&
			(matchingSiteTerms(a, b) || sameSiteCode(a, b)),

		// An operator can abbreviate the site's own name when moving it in the same town.
		(a: Site, b: Site) =>
			sameTown(a, b) &&
			sameOperator(a, b) &&
			keyContains(a.matchKeys[0] ?? "", b.matchKeys[0] ?? ""),
		(a: Site, b: Site) => sameTown(a, b) && sameStreetName(a, b) && siteNameContains(a, b),

		// Co-located units of the same operator still need a separate published name/code.
		(a: Site, b: Site) => sameAddress(a, b) && sameOperator(a, b) && matchingSiteTerms(a, b),
		(a: Site, b: Site) => sameAddress(a, b) && sameOperator(a, b) && sameSiteCode(a, b, true),
	];
	const aliases = new Map<string, string>();
	for (const matches of criteria) {
		for (const row of current) {
			if (oldKeys.has(row.nationalId) || aliases.has(row.nationalId)) continue;
			const candidates = previous.filter((old) => matches(old, row));
			const old = candidates[0];
			if (
				candidates.length !== 1 ||
				!old ||
				currentKeys.has(old.nationalId) ||
				[...aliases.values()].includes(old.nationalId)
			)
				continue;
			const reciprocal = current.filter((candidate) => matches(old, candidate));
			if (reciprocal.length !== 1 || reciprocal[0]?.nationalId !== row.nationalId) continue;
			aliases.set(row.nationalId, old.nationalId);
		}
	}

	const preserved = new Set(aliases.values());
	return {
		aliases,
		changedKeys: current.filter((row) => !oldKeys.has(row.nationalId)).length,
		unresolvedOld: previous.filter(
			(row) => !currentKeys.has(row.nationalId) && !preserved.has(row.nationalId),
		).length,
		unresolvedNew: current.filter(
			(row) => !oldKeys.has(row.nationalId) && !aliases.has(row.nationalId),
		).length,
	};
}

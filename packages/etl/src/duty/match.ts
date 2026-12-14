/**
 * Matching a rota's slots to the pharmacies' pages: by the official number the rota gives, else
 * by the address in the same place. Never a guess: an address two pages share links neither, and
 * the slot keeps the rota's own name and address.
 */
import { dutyAddressKey } from "@apercura/core/duty";
import type { Sql } from "../lib/db";
import type { DutyPlaceResolver, DutySlotRow, DutySource } from "./types";

/** A pharmacy's page at one of its places, as the matching reads it. */
export type DutyCandidate = {
	practitionerId: number;
	idScheme: string;
	nationalId: string;
	placeId: number;
	addressLine: string | null;
};

export type DutyMatch = {
	practitionerId: number | null;
	placeId: number | null;
	/** How the page was found, or why none was. */
	by: "id" | "address" | "ambiguous" | "none";
};

/** The pages of the source's market and kinds, at their active places. */
export async function loadDutyCandidates(sql: Sql, source: DutySource): Promise<DutyCandidate[]> {
	return sql<DutyCandidate[]>`
		SELECT p.id AS "practitionerId", p.id_scheme AS "idScheme", p.national_id AS "nationalId",
			s.place_id AS "placeId", s.address_line AS "addressLine"
		FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
		WHERE p.country = ${source.country} AND p.status = 'active' AND p.withheld_at IS NULL
			AND p.profession_code = ANY (${[...source.professionCodes]}::text[])
			AND s.place_id IS NOT NULL
		ORDER BY p.id, s.id
	`;
}

/**
 * Builds the matcher of a source's slots over its pages:
 *
 * 1. the official number, in the source's scheme: the page, at the slot's place when it is one of
 *    the page's, else at the page's only place;
 * 2. else the address (the source's `addressKey`, else `dutyAddressKey`) among the pages of the
 *    place the source resolves the slot to: one page there, it is the one; two or more, none
 *    (`ambiguous`).
 *
 * A slot matched to no page keeps the place the source resolves (null: it cannot be placed).
 */
export function buildDutyMatcher(
	candidates: readonly DutyCandidate[],
	idScheme: string | null,
	resolvePlace: DutyPlaceResolver,
	addressKey: (street: string) => string = dutyAddressKey,
): (slot: DutySlotRow) => DutyMatch {
	const byId = new Map<string, DutyCandidate[]>();
	const byAddress = new Map<string, Set<number>>();
	for (const candidate of candidates) {
		if (idScheme && candidate.idScheme === idScheme) {
			const list = byId.get(candidate.nationalId) ?? [];
			list.push(candidate);
			byId.set(candidate.nationalId, list);
		}
		const key = candidate.addressLine ? addressKey(candidate.addressLine) : "";
		if (!key) continue;
		const at = `${candidate.placeId}|${key}`;
		const ids = byAddress.get(at) ?? new Set<number>();
		ids.add(candidate.practitionerId);
		byAddress.set(at, ids);
	}
	return (slot) => {
		const resolved = resolvePlace(slot);
		const pages = slot.officialId ? byId.get(slot.officialId) : undefined;
		const page = pages?.[0];
		if (pages && page) {
			const places = [...new Set(pages.map((candidate) => candidate.placeId))];
			const placeId =
				resolved !== null && places.includes(resolved)
					? resolved
					: places.length === 1
						? page.placeId
						: (resolved ?? page.placeId);
			return { practitionerId: page.practitionerId, placeId, by: "id" };
		}
		const key = slot.street ? addressKey(slot.street) : "";
		if (resolved === null || !key) return { practitionerId: null, placeId: resolved, by: "none" };
		const ids = byAddress.get(`${resolved}|${key}`);
		if (!ids || ids.size === 0) return { practitionerId: null, placeId: resolved, by: "none" };
		if (ids.size > 1) return { practitionerId: null, placeId: resolved, by: "ambiguous" };
		const [practitionerId] = [...ids];
		return { practitionerId: practitionerId ?? null, placeId: resolved, by: "address" };
	};
}

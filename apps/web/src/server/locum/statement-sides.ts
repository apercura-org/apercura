import "server-only";
import type { LocumParty } from "@apercura/core/locum";
import { getDb } from "~/server/db";
import { getProContext } from "~/server/pro-context";
import { locumPractice } from "./practice";
import { hasLocumProfile } from "./profile";

/** A side the person may read statements on: the organization id is null for the locum's. */
export interface StatementSide {
	side: LocumParty;
	organizationId: string | null;
	/** An assistant reads and prepares, without committing the practice. */
	canEngage: boolean;
}

/** How the addresses name the sides (`?cote=`), as the replacements' own page does. */
const COTES = { remplacant: "locum", cabinet: "practice" } as const;

/**
 * The sides of the person, and the one a page shows: the one asked for in the address, else the
 * locum's. Navigation only: every procedure checks again. A locum whose page is being checked
 * keeps the statements of what they already did, so the profile alone counts.
 */
export async function statementSides(userId: string, cote: string | string[] | undefined) {
	const practice = locumPractice((await getProContext(userId)).practices);
	const sides: StatementSide[] = [
		...((await hasLocumProfile(getDb(), userId))
			? [{ side: "locum", organizationId: null, canEngage: true } as const]
			: []),
		...(practice
			? [
					{
						side: "practice",
						organizationId: practice.organizationId,
						canEngage: practice.role !== "assistant",
					} as const,
				]
			: []),
	];
	const asked = typeof cote === "string" ? COTES[cote as keyof typeof COTES] : undefined;
	return { sides, current: sides.find(({ side }) => side === asked) ?? sides[0] };
}

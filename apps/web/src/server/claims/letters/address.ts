import { type ClaimedPage, formatPersonName, REGISTRY_EMAIL_KINDS } from "@apercura/core";
import { type PostalPlace, postalKey, postalLines } from "@apercura/core/claim-letter";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";

/*
 * Where a letter goes: the address the register holds, never one the claimant or the page's owner
 * gave. A practitioner's is the one of their practice or health centre, main activity first; a
 * hospital's mail room proves nothing. A structure's is its own.
 */

/** The places of the register for a page, as far as the post is concerned. */
export async function registryPlaces(
	db: Executor,
	page: ClaimedPage & { id: number },
): Promise<PostalPlace[]> {
	const isStructure = page.idScheme === FR_FINESS_SCHEME;
	const rows = await db.execute<PostalPlace & { kind: string }>(sql`
		SELECT a.practice_kind AS kind, coalesce(s.name, s.finess_name) AS name,
			s.address_complement AS complement, s.address_line AS street, s.distribution, s.postcode,
			coalesce(s.commune_label, pl.name) AS town
		FROM directory.activities a
		JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL AND s.source <> 'owner'
		LEFT JOIN directory.places pl ON pl.id = s.place_id
		WHERE a.practitioner_id = ${page.id} AND a.removed_at IS NULL AND a.source <> 'owner'
		ORDER BY a.is_primary DESC, a.id
	`);
	return rows
		.filter((row) => isStructure || REGISTRY_EMAIL_KINDS.includes(row.kind))
		.map(({ kind: _kind, ...place }) => (isStructure ? { ...place, name: null } : place));
}

export interface LetterAddress {
	/** The practitioner, or the structure by the name of the register. */
	recipient: string;
	lines: string[];
	key: string;
}

/** The address a letter about this page would go to, or null when the register holds none. */
export async function letterAddress(
	db: Executor,
	page: ClaimedPage & { id: number; firstName: string; lastName: string },
): Promise<LetterAddress | null> {
	for (const place of await registryPlaces(db, page)) {
		const lines = postalLines(place);
		if (!lines) continue;
		const recipient =
			page.idScheme === FR_FINESS_SCHEME
				? page.lastName
				: `${page.firstName} ${formatPersonName(page.lastName, { familyName: true })}`;
		return { recipient: recipient.trim(), lines, key: postalKey(place) };
	}
	return null;
}

/** Whether the register still holds the address a letter was made for. */
export async function addressStillHeld(
	db: Executor,
	page: ClaimedPage & { id: number },
	key: string,
): Promise<boolean> {
	return (await registryPlaces(db, page)).some((place) => postalKey(place) === key);
}

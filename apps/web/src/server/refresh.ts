import "server-only";
import type { Sql } from "@apercura/db";
import { revalidateTag } from "next/cache";
import { cacheTags } from "./cache-tags";

export type Revalidate = (tag: string) => void;

/**
 * Expires a cache tag at once (`expire: 0`): the next visit renders fresh
 * data. Outside a Next.js request (tests, scripts) there is no cache to
 * expire, and Next.js throws an invariant error: ignored there.
 */
export const expireTag: Revalidate = (tag) => {
	try {
		revalidateTag(tag, { expire: 0 });
	} catch (error) {
		if (!(error instanceof Error && error.message.includes("static generation store missing"))) {
			throw error;
		}
	}
};

/**
 * Rebuilds the read models of some practitioners (indexable flag, page,
 * search document) after an app-side change, then expires their cache tags:
 * the practitioner pages, the listings and establishments that show them, and
 * the pages of pharmacies on duty that link them (`dutyTagsOf`), which print
 * the page's phone where the rota gives none: an owner who hides it, or a
 * withheld page, leaves them at once.
 */
export async function refreshPractitioners(
	sql: Sql,
	ids: readonly number[],
	revalidate: Revalidate = expireTag,
): Promise<string[]> {
	const unique = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
	if (unique.length === 0) return [];
	const [row] = await sql<{ tags: string[] }[]>`
		SELECT directory.refresh_practitioner(${unique}::integer[]) AS tags
	`;
	const tags = [...(row?.tags ?? []), ...(await dutyTagsOf(sql, unique))];
	for (const tag of tags) revalidate(tag);
	// Sitemaps list indexable pages: an owner edit or a withheld page changes them.
	revalidate(cacheTags.sitemap);
	return tags;
}

/**
 * The cache tags of the pages of pharmacies on duty that list a slot of these practitioners
 * (`getDutyEntries`): their market's, and those of the slot's place, of the commune it is an
 * arrondissement of and of its department, as the duty refresh queues them.
 */
export async function dutyTagsOf(sql: Sql, ids: readonly number[]): Promise<string[]> {
	if (ids.length === 0) return [];
	const rows = await sql<{ country: string; placeId: number | null }[]>`
		SELECT DISTINCT d.country, x.place_id AS "placeId"
		FROM directory.pharmacy_duty d
		JOIN directory.places p ON p.id = d.place_id
		CROSS JOIN LATERAL (
			SELECT p.id AS place_id
			UNION ALL SELECT p.parent_id WHERE p.parent_id IS NOT NULL
			UNION ALL SELECT dp.id FROM directory.places dp
				WHERE dp.country = p.country AND dp.kind = 'department' AND dp.code = p.department_code
			UNION ALL SELECT NULL::integer
		) x
		WHERE d.practitioner_id = ANY (${[...ids]}::integer[])
	`;
	return [...new Set(rows.map((item) => cacheTags.duty(item.country, item.placeId)))].sort();
}

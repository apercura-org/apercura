import "server-only";
import { isTerritorySlug } from "@apercura/core/territories";
import { territories } from "@apercura/db/schema";
import { and, asc, eq } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { contentOf } from "./content";

/** A territory whose page is online, or null: a draft and a suspended one are nobody's to see. */
export async function publishedTerritory(db: Executor, slug: string) {
	if (!isTerritorySlug(slug)) return null;
	const [row] = await db
		.select()
		.from(territories)
		.where(and(eq(territories.slug, slug), eq(territories.status, "published")));
	return row ? { id: row.id, name: row.name, slug: row.slug, ...contentOf(row) } : null;
}
export type PublishedTerritory = NonNullable<Awaited<ReturnType<typeof publishedTerritory>>>;

/** The pages the sitemap lists. */
export async function publishedTerritorySlugs(db: Executor): Promise<string[]> {
	const rows = await db
		.select({ slug: territories.slug })
		.from(territories)
		.where(eq(territories.status, "published"))
		.orderBy(asc(territories.slug));
	return rows.map((row) => row.slug);
}

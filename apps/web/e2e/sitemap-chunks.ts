import type { APIRequestContext } from "@playwright/test";

/**
 * Every chunk of one kind of a market's sitemap (`/sitemaps/{market}/{kind}-{n}.xml`), joined,
 * as the sitemap index lists them. A chunk holds the rows whose id falls in its range of 20,000
 * (`SITEMAP_CHUNK`), and the ids are shared by every market: a market's pages move to a later
 * chunk as the markets imported before it grow (Belgium's listings moved to `listes-1` when
 * Germany's care homes were added, #327). A spec reads the chunks from the index, never a
 * chunk number of its own.
 */
export async function sitemapOf(
	request: APIRequestContext,
	market: string,
	kind: "praticiens" | "listes" | "lieux" | "etablissements" | "gardes",
): Promise<string> {
	const index = await (await request.get("/sitemap.xml")).text();
	const chunks = [
		...index.matchAll(new RegExp(`/sitemaps/${market}/${kind}-(\\d+)\\.xml<`, "g")),
	].map((match) => match[1]);
	if (chunks.length === 0) throw new Error(`The sitemap index lists no ${market} ${kind} chunk`);
	const texts = await Promise.all(
		chunks.map(async (chunk) =>
			(await request.get(`/sitemaps/${market}/${kind}-${chunk}.xml`)).text(),
		),
	);
	return texts.join("\n");
}

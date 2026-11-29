import { connection } from "next/server";
import { homeAlternates } from "~/lib/seo";
import { siteOrigin } from "~/lib/site-url";
import { urlSetXml, xmlResponse } from "~/lib/sitemap-xml";

/**
 * The pages outside every market: the international home, with the homes' hreflang set.
 * Rendered at request time so APP_URL is the runtime one.
 */
export async function GET() {
	await connection();
	return xmlResponse(urlSetXml([{ loc: `${siteOrigin()}/`, alternates: homeAlternates() }]));
}

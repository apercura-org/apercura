import { MARKET_LOCALES } from "~/i18n/locales";
import { parseLocalizedCardSegment } from "~/lib/og-files";
import { parseAnyPractitionerKey, parsePractitionerKey } from "~/lib/practitioner-key";
import { PUBLIC_PAGE_CACHE_CONTROL } from "~/lib/public-cache";
import { hasDatabaseUrl } from "~/server/db";
import { pngResponse } from "~/server/og/png";
import { practitionerOgImage } from "~/server/og/practitioner-image";

/**
 * The Open Graph image of a practitioner page: `/og/praticien/{segment}.png`, the page's own
 * slug, marked `gb.` for a UK page (only its identifier counts, an RPPS number, an Austrian list
 * key or a UK practice key, so a renamed page keeps its image), printed in its market's language;
 * marked with a locale's segment instead (`fr-en.{slug}`, `ch-fr.{slug}`), printed in that
 * locale's (~/lib/og-files). 404 for a malformed identifier (no database access), an unknown
 * page, or one withheld by a removal request. The PNG is cached with the page's tags
 * (~/server/og/practitioner-image); shared caches keep it as briefly as the page itself.
 */
export async function GET(_request: Request, { params }: RouteContext<"/og/praticien/[file]">) {
	const { file } = await params;
	const segment = file.endsWith(".png") ? file.slice(0, -4) : null;
	const localized = segment ? parseLocalizedCardSegment(segment) : null;
	const key = localized
		? parsePractitionerKey(localized.locale, localized.slug)
		: segment
			? parseAnyPractitionerKey(segment)
			: null;
	if (!key || !hasDatabaseUrl()) return new Response("Not found", { status: 404 });
	const { country, idScheme, nationalId } = key;
	// A localized segment's key is of its locale's market (`parsePractitionerKey`).
	const png = await practitionerOgImage(
		{ country, idScheme, nationalId },
		localized?.locale ?? MARKET_LOCALES[country],
	);
	if (!png) return new Response("Not found", { status: 404 });
	return pngResponse(png, PUBLIC_PAGE_CACHE_CONTROL);
}

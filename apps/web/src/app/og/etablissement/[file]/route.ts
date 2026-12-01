import { parseEstablishmentSegment } from "@apercura/core";
import { marketOf } from "~/i18n/locales";
import { parseLocalizedCardSegment } from "~/lib/og-files";
import { PUBLIC_PAGE_CACHE_CONTROL } from "~/lib/public-cache";
import { hasDatabaseUrl } from "~/server/db";
import { establishmentOgImage } from "~/server/og/establishment-image";
import { pngResponse } from "~/server/og/png";

/**
 * The Open Graph image of an establishment page (France's FINESS establishments):
 * `/og/etablissement/{slug}.png` in French, `/og/etablissement/fr-en.{slug}.png` in another of
 * France's locales (~/lib/og-files). 404 for a segment that names no FINESS number (no database
 * access) or no page. Cached as the page is (~/server/og/establishment-image); shared caches keep
 * it as briefly as the page itself.
 */
export async function GET(_request: Request, { params }: RouteContext<"/og/etablissement/[file]">) {
	const { file } = await params;
	const segment = file.endsWith(".png") ? file.slice(0, -4) : "";
	const localized = parseLocalizedCardSegment(segment);
	const locale = localized ? localized.locale : "fr";
	const slug = localized ? localized.slug : segment;
	const parsed = marketOf(locale) === "FR" ? parseEstablishmentSegment(slug) : null;
	if (!parsed || !hasDatabaseUrl()) return new Response("Not found", { status: 404 });
	const png = await establishmentOgImage(slug, parsed.finess, locale);
	if (!png) return new Response("Not found", { status: 404 });
	return pngResponse(png, PUBLIC_PAGE_CACHE_CONTROL);
}

import { ogImageFiles, parseOgImageFile } from "~/lib/og-files";
import { genericOgImage } from "~/server/og/generic-image";
import { pngResponse } from "~/server/og/png";

/**
 * The generic Open Graph images, in the language of the page that shares them (~/lib/og-files):
 * one per profession of France's register in France's languages (`/og/medecin.png`,
 * `/og/fr-en.infirmier.png`…), and the directory's in every locale (`/og/annuaire.png`,
 * `/og/gb.annuaire.png`, `/og/ch-fr.annuaire.png`…), printed from the locale's own catalog
 * (~/server/og/generic-image). Prerendered at build time, one file each; any other name answers
 * 404. Practitioner and establishment pages have their own cards (`/og/praticien/…`,
 * `/og/etablissement/…`), with these as the fallback.
 */
export function generateStaticParams() {
	return ogImageFiles().map((image) => ({ image }));
}

export async function GET(_request: Request, { params }: RouteContext<"/og/[image]">) {
	const parsed = parseOgImageFile((await params).image);
	if (!parsed) return new Response("Not found", { status: 404 });
	return pngResponse(await genericOgImage(parsed.image, parsed.locale));
}

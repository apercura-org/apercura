import {
	cyKindSlugOf,
	deKindSlugOf,
	dkKindSlugOf,
	eeKindSlugOf,
	esKindSlugOf,
	fiKindSlugOf,
	hrKindSlugOf,
	icelandKindSlugOf,
	isHrFacilityProfession,
	nlKindSlugOf,
	noKindSlugOf,
	seKindSlugOf,
	skKindSlugOf,
} from "@apercura/core/taxonomy";
import { professionSlugOf } from "~/lib/market";
import { listsPractices } from "~/lib/markets";
import { type SiteView, siteViews } from "~/lib/practitioner-view";
import type { PractitionerPayload } from "~/server/queries/types";

/*
 * What a practitioner's page prints, decided once for the page (`/[locale]/praticien/[slug]`) and
 * the MCP server's `get_page`, so an assistant never reads more than the page shows.
 */

/** A Croatian institution of HZZO's lists (not a doctor): its locations are its own premises. */
export function isInstitutionPage(
	payload: Pick<PractitionerPayload, "country" | "professionCode">,
) {
	return payload.country === "HR" && isHrFacilityProfession(payload.professionCode);
}

/**
 * The places a page prints, primary first: without their phone when the owner hid it
 * (`showPhone`), and named after the practice (`name`) where the place is the practice's or
 * facility's own address (a market listing practices, or a Croatian institution's locations).
 */
export function pageSites(
	payload: PractitionerPayload,
	input: { showPhone: boolean; name: string },
): SiteView[] {
	const institution = isInstitutionPage(payload);
	return siteViews(payload)
		.map((site) => (input.showPhone ? site : { ...site, phone: null }))
		.map((site, index) =>
			((listsPractices(payload.country) && index === 0) || institution) && !site.name
				? { ...site, name: input.name }
				: site,
		);
}

/**
 * The slug whose singular label says what a page's practitioner or facility is: a Spanish
 * centre's, German facility's, Estonian provider's, Norwegian establishment's, Cypriot, Swedish,
 * Dutch, Danish, Icelandic or Slovak facility's, or Croatian institution's kind has a singular
 * label of its own ("Consultorio local", "Reha-Klinik", "Perearstikeskus", "Legekontor",
 * "Φαρμακείο", "Öppenvårdsapotek", "Apoteksfilial", "Lyfjaútibú", "Všeobecná ambulancia pre
 * dospelých", "Poliklinika"); any other profession its profession's slug. Shared by the
 * practitioner page and the MCP server's `get_page`, so both name it the same way.
 */
export function professionKindSlugOf(professionCode: string): string {
	return (
		esKindSlugOf(professionCode) ??
		deKindSlugOf(professionCode) ??
		eeKindSlugOf(professionCode) ??
		noKindSlugOf(professionCode) ??
		fiKindSlugOf(professionCode) ??
		cyKindSlugOf(professionCode) ??
		seKindSlugOf(professionCode) ??
		nlKindSlugOf(professionCode) ??
		dkKindSlugOf(professionCode) ??
		icelandKindSlugOf(professionCode) ??
		hrKindSlugOf(professionCode) ??
		skKindSlugOf(professionCode) ??
		professionSlugOf(professionCode)
	);
}

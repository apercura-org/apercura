import { describe, expect, it } from "vitest";
import { careKindsOfListing, equivalentListing } from "./care-kinds";
import {
	FR_PROFESSIONS,
	FR_SPECIALTIES,
	isListingSlug,
	isReservedSegment,
	listingSlugFor,
	professionOfListingSlug,
} from "./fr";
import {
	FR_ESTABLISHMENT_KINDS,
	FR_ESTABLISHMENT_LISTING_SLUGS,
	frEstablishmentKindOfListing,
	frEstablishmentProfessionOf,
	frEstablishmentProfessionOfListing,
	isFrEstablishmentListingSlug,
	isFrEstablishmentProfession,
	isFrStructureProfession,
} from "./fr-establishments";

describe("France's establishments (#323)", () => {
	it("keeps the categories patients visit or contact, each in one kind", () => {
		expect(frEstablishmentProfessionOf("620")).toBe("FR_PHARMACY");
		expect(frEstablishmentProfessionOf("500")).toBe("FR_NURSING_HOME");
		expect(frEstablishmentProfessionOf("611")).toBe("FR_LABORATORY");
		expect(frEstablishmentProfessionOf("124")).toBe("FR_HEALTH_CENTRE");
		expect(frEstablishmentProfessionOf("603")).toBe("FR_MULTIPROFESSIONAL_PRACTICE");
		expect(frEstablishmentProfessionOf("156")).toBe("FR_CMP");
		expect(frEstablishmentProfessionOf("189")).toBe("FR_CMPP");
		expect(frEstablishmentProfessionOf("355")).toBe("FR_HOSPITAL");
		const categories = Object.values(FR_ESTABLISHMENT_KINDS).flatMap((kind) => kind.categories);
		expect(new Set(categories).size).toBe(categories.length);
	});

	it("lets only health centres and multi-professional practices be managed by their structure", () => {
		expect(Object.keys(FR_ESTABLISHMENT_KINDS).filter(isFrStructureProfession)).toEqual([
			"FR_HEALTH_CENTRE",
			"FR_MULTIPROFESSIONAL_PRACTICE",
		]);
		for (const other of ["FR_PHARMACY", "FR_HOSPITAL", "FR_SEXUAL_HEALTH", "10", null]) {
			expect(isFrStructureProfession(other)).toBe(false);
		}
	});

	it("leaves out legal entities, head offices, home services and social care", () => {
		// Propharmacie, home help and nursing services, CPTS, coordination, social housing,
		// disability institutes, schools, other hospital-law entities.
		for (const category of ["627", "460", "354", "604", "606", "202", "183", "300", "698"]) {
			expect(frEstablishmentProfessionOf(category)).toBeNull();
		}
		expect(frEstablishmentProfessionOf(null)).toBeNull();
	});

	it("lists each kind under a listing of its own, never a profession's or a reserved segment", () => {
		const professionSlugs = new Set([
			...Object.values(FR_PROFESSIONS).map((profession) => profession.slug),
			...Object.values(FR_SPECIALTIES).map((specialty) => specialty.slug),
		]);
		expect(new Set(FR_ESTABLISHMENT_LISTING_SLUGS).size).toBe(
			FR_ESTABLISHMENT_LISTING_SLUGS.length,
		);
		for (const slug of FR_ESTABLISHMENT_LISTING_SLUGS) {
			expect(professionSlugs.has(slug), slug).toBe(false);
			expect(isReservedSegment(slug), slug).toBe(false);
			expect(isListingSlug(slug), slug).toBe(true);
			expect(isFrEstablishmentListingSlug(slug)).toBe(true);
		}
		expect(isFrEstablishmentListingSlug("cardiologue")).toBe(false);
	});

	it("maps a profession and its listing both ways", () => {
		for (const [code, kind] of Object.entries(FR_ESTABLISHMENT_KINDS)) {
			expect(isFrEstablishmentProfession(code)).toBe(true);
			expect(listingSlugFor(code, null)).toBe(kind.slug);
			expect(professionOfListingSlug(kind.slug)).toBe(code);
			expect(frEstablishmentProfessionOfListing(kind.slug)).toBe(code);
			expect(frEstablishmentKindOfListing(kind.slug)).toBe(kind);
		}
		expect(isFrEstablishmentProfession("10")).toBe(false);
		expect(professionOfListingSlug("cardiologue")).toBe("10");
	});

	it("leads a search on another market's pages to the same kind of place in France", () => {
		expect(equivalentListing("apotheken", "DE", "FR")).toBe("pharmacie");
		expect(equivalentListing("ospedali", "IT", "FR")).toBe("hopital");
		expect(equivalentListing("pflegeheim", "CH", "FR")).toBe("ehpad");
		expect(careKindsOfListing("laboratoire", "FR")).toEqual(["laboratory-medicine"]);
	});
});

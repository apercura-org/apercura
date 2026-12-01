import { describe, expect, it } from "vitest";
import {
	AT_DENTIST,
	AT_DOCTOR,
	AT_RESERVED_SEGMENTS,
	AT_SPECIALTIES,
	allAtListingSlugs,
	atListingSlugFor,
	atSpecialtyCodeOf,
	isAtListingSlug,
	primaryAtSpecialty,
} from "./at";
import { allListingSlugs } from "./fr";

describe("the Austrian taxonomy", () => {
	it("reads the Vienna and Styria spellings of one specialty as one code", () => {
		const code = (raw: string) => {
			const label = atSpecialtyCodeOf(raw);
			return label.kind === "specialty" ? label.code : label.kind;
		};
		expect(code("Allgemeinmedizin")).toBe("allgemeinmedizin");
		expect(code("AM - Allgemein Medizin")).toBe("allgemeinmedizin");
		expect(code("FA - Allgemeinmedizin und Familienmedizin")).toBe("allgemein-und-familienmedizin");
		expect(code("Allgemein- und Familienmedizin")).toBe("allgemein-und-familienmedizin");
		expect(code("Frauenheilkunde u. Geburtshilfe")).toBe("frauenheilkunde-und-geburtshilfe");
		expect(code("FA - Frauenheilkunde und Geburtshilfe")).toBe("frauenheilkunde-und-geburtshilfe");
		expect(code("Radiologie (ÄAO 1989)")).toBe("radiologie");
		expect(code("Orthopädie und Traumalogie")).toBe("orthopaedie-und-traumatologie");
		expect(code("Pharmakologie und Toxikologie")).toBe("pharmakologie-und-toxikologie");
		expect(code("FA - Psychatrie und Neurologie")).toBe("psychiatrie-und-neurologie");
		expect(code("Innere Medizin u. Hämatologie u. Internistische Onkologie")).toBe(
			"innere-medizin-und-haematologie-und-internistische-onkologie",
		);
		expect(code("FA - Plastische, ästhetische u. rekonstruktive Chirurgie")).toBe(
			"plastische-rekonstruktive-und-aesthetische-chirurgie",
		);
	});

	it("lists doctors without a specialty under the profession and reports unknown labels", () => {
		expect(atSpecialtyCodeOf("Approbierte*r Ärzt*in")).toEqual({ kind: "none" });
		expect(atSpecialtyCodeOf("FA - Approbierter Arzt")).toEqual({ kind: "none" });
		expect(atSpecialtyCodeOf("unbekannt")).toEqual({ kind: "none" });
		expect(atSpecialtyCodeOf("")).toEqual({ kind: "none" });
		expect(atSpecialtyCodeOf("Erfundene Heilkunde")).toEqual({
			kind: "unknown",
			key: "erfundene-heilkunde",
		});
		expect(atListingSlugFor(AT_DOCTOR, null)).toBe("aerzte");
		expect(atListingSlugFor(AT_DOCTOR, "erfundene-heilkunde")).toBe("aerzte");
		expect(atListingSlugFor(AT_DOCTOR, "innere-medizin-und-kardiologie")).toBe("kardiologie");
		expect(atListingSlugFor("10", "allgemeinmedizin")).toBeNull();
		expect(atListingSlugFor(AT_DENTIST, null)).toBe("zahnaerzte");
		expect(atListingSlugFor(AT_DENTIST, "allgemeinmedizin")).toBe("zahnaerzte");
	});

	it("keeps listing slugs German, apart from the French ones and from the route segments", () => {
		const french = allListingSlugs();
		for (const slug of allAtListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(french.has(slug)).toBe(false);
			expect(AT_RESERVED_SEGMENTS as readonly string[]).not.toContain(slug);
			expect(isAtListingSlug(slug)).toBe(true);
		}
		expect(isAtListingSlug("arzt")).toBe(false);
		expect(isAtListingSlug("cardiologue")).toBe(false);
		for (const code of Object.keys(AT_SPECIALTIES)) expect(code).toMatch(/^[a-z0-9-]+$/);
	});

	const rows = (...codes: (string | null)[]) => codes.map((code) => ({ code, rank: null }));

	it("lists a specialist who is also a general practitioner as the specialist", () => {
		expect(primaryAtSpecialty(rows("allgemeinmedizin", "innere-medizin", "allgemeinmedizin"))).toBe(
			"innere-medizin",
		);
		expect(primaryAtSpecialty(rows("kardiologie", "urologie", "urologie"))).toBe("urologie");
		expect(primaryAtSpecialty(rows("urologie", "kardiologie"))).toBe("kardiologie");
		expect(primaryAtSpecialty(rows("allgemeinmedizin", "allgemein-und-familienmedizin"))).toBe(
			"allgemein-und-familienmedizin",
		);
		expect(primaryAtSpecialty(rows(null, null))).toBeNull();
		expect(primaryAtSpecialty([])).toBeNull();
	});

	it("lists a doctor as a general practitioner when the list ranks general practice first", () => {
		// Vienna: Allgemeinmedizin at ordination 1 (the contracted one), Nuklearmedizin at 2.
		expect(
			primaryAtSpecialty([
				{ code: "allgemeinmedizin", rank: 1 },
				{ code: "nuklearmedizin", rank: 2 },
			]),
		).toBe("allgemeinmedizin");
		// The specialist practice first: the specialist, even with the family-medicine title.
		expect(
			primaryAtSpecialty([
				{ code: "allgemein-und-familienmedizin", rank: 2 },
				{ code: "orthopaedie-und-orthopaedische-chirurgie", rank: 1 },
			]),
		).toBe("orthopaedie-und-orthopaedische-chirurgie");
		// Both titles at the first practice: the specialist.
		expect(
			primaryAtSpecialty([
				{ code: "innere-medizin-und-kardiologie", rank: 1 },
				{ code: "allgemeinmedizin", rank: 1 },
			]),
		).toBe("innere-medizin-und-kardiologie");
		// Rows without a known specialty do not rank.
		expect(
			primaryAtSpecialty([
				{ code: null, rank: 1 },
				{ code: "allgemeinmedizin", rank: 2 },
				{ code: "radiologie", rank: 3 },
			]),
		).toBe("allgemeinmedizin");
	});

	it("lists a holder of the family-medicine title as a general practitioner in unranked lists", () => {
		// Styria: "FA - Allgemeinmedizin und Familienmedizin" and "FA - Anästhesiologie und
		// Intensivmedizin" at one main practice, in alphabetical order.
		expect(
			primaryAtSpecialty(
				rows("allgemein-und-familienmedizin", "anaesthesiologie-und-intensivmedizin"),
			),
		).toBe("allgemein-und-familienmedizin");
		// The general-practice title alone keeps the specialist.
		expect(
			primaryAtSpecialty(rows("allgemeinmedizin", "anaesthesiologie-und-intensivmedizin")),
		).toBe("anaesthesiologie-und-intensivmedizin");
	});

	it("lists a doctor with a general-practice-only practice as a general practitioner (#289)", () => {
		// Salzburg: a GP at a primary care unit (general practice only there) who also holds
		// psychiatry at another practice.
		expect(
			primaryAtSpecialty([
				{ code: "allgemeinmedizin", rank: null, practice: "mittersill" },
				{ code: "allgemeinmedizin", rank: null, practice: "wals" },
				{ code: "psychiatrie", rank: null, practice: "wals" },
			]),
		).toBe("allgemeinmedizin");
		// A practice of the other specialty only as well: the specialist, as before.
		expect(
			primaryAtSpecialty([
				{ code: "unfallchirurgie", rank: null, practice: "elsbethen" },
				{ code: "allgemeinmedizin", rank: null, practice: "salzburg" },
			]),
		).toBe("unfallchirurgie");
		// Both specialties at every practice: the specialist.
		expect(
			primaryAtSpecialty([
				{ code: "allgemeinmedizin", rank: null, practice: "a" },
				{ code: "innere-medizin", rank: null, practice: "a" },
			]),
		).toBe("innere-medizin");
	});
});

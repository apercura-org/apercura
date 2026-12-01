import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { allChListingSlugs } from "./ch";
import { allCzListingSlugs } from "./cz";
import { allDeTaxonomySlugs } from "./de";
import { allEsTaxonomySlugs } from "./es";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";
import { allItListingSlugs } from "./it";
import {
	allPlListingSlugs,
	classifyPlEstablishment,
	classifyPlSite,
	isPlListingSlug,
	PL_DENTAL,
	PL_DIAGNOSTICS,
	PL_HOSPICE,
	PL_HOSPITAL,
	PL_LONG_TERM_CARE,
	PL_NURSING,
	PL_OTHER,
	PL_OUT_OF_HOURS,
	PL_PRIMARY_CARE,
	PL_REHABILITATION,
	PL_RESERVED_SEGMENTS,
	PL_RESIDENTIAL,
	PL_SPA,
	PL_SPECIALIST,
	plEstablishmentKindOfSites,
	plListingSlugFor,
	plProfessionOfListingSlug,
	plSpecialtyOfCell,
	primaryPlSpecialty,
} from "./pl";

describe("the Polish taxonomy", () => {
	it("reads a hospital from its kind of activity, a sanatorium from its spa wards", () => {
		expect(classifyPlEstablishment("1", ["4000", "4500", "4900"])).toEqual({
			professionCode: PL_HOSPITAL,
			specialtyCode: null,
		});
		expect(classifyPlEstablishment("1", []).professionCode).toBe(PL_HOSPITAL);
		expect(classifyPlEstablishment("1", ["6100", "1310"]).professionCode).toBe(PL_SPA);
		// A misprinted kind with hospital wards is a hospital.
		expect(classifyPlEstablishment("HP.3.2", ["4000"]).professionCode).toBe(PL_HOSPITAL);
	});

	it("tells the inpatient care outside hospitals apart by their cells", () => {
		expect(classifyPlEstablishment("2", ["2184", "5170"]).professionCode).toBe(PL_HOSPICE);
		expect(classifyPlEstablishment("2", ["5170", "4924"]).professionCode).toBe(PL_LONG_TERM_CARE);
		expect(classifyPlEstablishment("2", ["6500", "1310"]).professionCode).toBe(PL_SPA);
		expect(classifyPlEstablishment("2", ["2742"]).professionCode).toBe("PL_ADDICTION");
		expect(classifyPlEstablishment("2", ["2306", "1310"]).professionCode).toBe(PL_RESIDENTIAL);
		expect(classifyPlEstablishment(null, ["5160"]).professionCode).toBe(PL_LONG_TERM_CARE);
	});

	it("reads an outpatient establishment from its cells, primary care first", () => {
		const kind = (cells: string[]) => classifyPlEstablishment("3", cells).professionCode;
		expect(kind(["0010", "0032", "1100", "1800"])).toBe(PL_PRIMARY_CARE);
		expect(kind(["0014"])).toBe(PL_PRIMARY_CARE);
		expect(kind(["0016"])).toBe(PL_OUT_OF_HOURS);
		expect(kind(["2180", "0010"])).toBe(PL_PRIMARY_CARE);
		expect(kind(["1100", "9450"])).toBe(PL_SPECIALIST);
		expect(kind(["1800", "1820", "9450"])).toBe(PL_DENTAL);
		expect(kind(["1310", "1300"])).toBe(PL_REHABILITATION);
		expect(kind(["0032", "0034"])).toBe(PL_NURSING);
		expect(kind(["2142"])).toBe(PL_NURSING);
		expect(kind(["7100", "7110"])).toBe(PL_DIAGNOSTICS);
		expect(kind(["9450"])).toBe(PL_OTHER);
		expect(kind([])).toBe(PL_OTHER);
	});

	it("files a hospice only when hospice care is its main activity (issue #224)", () => {
		const kind = (cells: string[]) => classifyPlEstablishment("3", cells).professionCode;
		// Home hospice teams, alone or with the nurses, clinics and rehabilitation a hospice runs.
		expect(kind(["2180"])).toBe(PL_HOSPICE);
		expect(kind(["2142", "2180"])).toBe(PL_HOSPICE);
		expect(kind(["1180", "1222", "1790", "2146", "2180", "9450"])).toBe(PL_HOSPICE);
		expect(kind(["1181", "1616", "1790", "1861", "1871", "2147", "2181"])).toBe(PL_HOSPICE);
		// One or two other specialist clinics beside the teams still make a hospice.
		expect(kind(["1000", "1180", "1240", "2180"])).toBe(PL_HOSPICE);
		// A GP clinic with a home hospice team stays a GP clinic (SPECJALMED, Wiśniowa).
		expect(kind(["0010", "0011", "0032", "0034", "1310", "2142", "2180"])).toBe(PL_PRIMARY_CARE);
		expect(kind(["0016", "1000", "1220", "2180"])).toBe(PL_OUT_OF_HOURS);
		expect(kind(["1800", "1820", "2180"])).toBe(PL_DENTAL);
		// A clinic of three specialist fields or more is a specialist clinic.
		expect(kind(["1100", "1220", "1500", "1180", "2180"])).toBe(PL_SPECIALIST);
		// A rehabilitation centre with a home hospice team is a rehabilitation centre.
		expect(kind(["1300", "1310", "1312", "1314", "1316", "1320", "2180"])).toBe(PL_REHABILITATION);
	});

	it("files inpatient hospices before care homes, home hospice teams after them", () => {
		const kind = (cells: string[]) => classifyPlEstablishment("2", cells).professionCode;
		expect(kind(["2184", "4924"])).toBe(PL_HOSPICE);
		expect(kind(["2182", "5170"])).toBe(PL_HOSPICE);
		// The withdrawn inpatient hospice code, inside the care homes' range.
		expect(kind(["5180"])).toBe(PL_HOSPICE);
		// A care home with a home hospice team or a palliative ward is a care home.
		expect(kind(["2180", "5170"])).toBe(PL_LONG_TERM_CARE);
		expect(kind(["4180", "5170"])).toBe(PL_LONG_TERM_CARE);
		// Home hospice teams or a palliative ward alone are a hospice.
		expect(kind(["2180"])).toBe(PL_HOSPICE);
		expect(kind(["4180"])).toBe(PL_HOSPICE);
	});

	it("leaves out establishments nobody visits", () => {
		expect(classifyPlEstablishment("3", ["0040", "0041"])).toEqual({
			professionCode: null,
			reason: "school nurses only",
		});
		expect(classifyPlEstablishment("3", ["3112", "3114", "9250"])).toEqual({
			professionCode: null,
			reason: "emergency or transport teams only",
		});
		expect(classifyPlEstablishment("3", ["8500"])).toEqual({
			professionCode: null,
			reason: "blood bank only",
		});
		// A school nurse next to a doctor keeps the clinic.
		expect(classifyPlEstablishment("3", ["0040", "0010"]).professionCode).toBe(PL_PRIMARY_CARE);
	});

	it("lists a specialist clinic under its most specific field, or as a clinic of many fields", () => {
		expect(plSpecialtyOfCell("1100")).toBe("kardiologia");
		expect(plSpecialtyOfCell("1101")).toBe("kardiologia");
		expect(plSpecialtyOfCell("1700")).toBe("psychiatria");
		expect(plSpecialtyOfCell("1070")).toBeNull();
		expect(plSpecialtyOfCell("abcd")).toBeNull();
		expect(primaryPlSpecialty(["1000", "1100"])).toBe("kardiologia");
		expect(primaryPlSpecialty(["1500", "1640"])).toBe("urologia");
		expect(primaryPlSpecialty(["1100", "1200", "1220"])).toBeNull();
		expect(primaryPlSpecialty(["1070"])).toBeNull();
		expect(classifyPlEstablishment("3", ["1450", "9450"])).toEqual({
			professionCode: PL_SPECIALIST,
			specialtyCode: "ginekologia",
		});
		expect(plListingSlugFor(PL_SPECIALIST, "kardiologia")).toBe("poradnie-kardiologiczne");
		expect(plListingSlugFor(PL_SPECIALIST, null)).toBe("przychodnie-specjalistyczne");
		expect(plListingSlugFor(PL_SPECIALIST, "nieznana")).toBe("przychodnie-specjalistyczne");
		expect(plListingSlugFor(PL_PRIMARY_CARE, "kardiologia")).toBe("przychodnie-poz");
		expect(plListingSlugFor("XX", null)).toBeNull();
	});

	it("never shares a listing slug with another market", () => {
		const others = new Set([
			...allListingSlugs(),
			...allAtListingSlugs(),
			...allGbListingSlugs(),
			...allCzListingSlugs(),
			...allEsTaxonomySlugs(),
			...allItListingSlugs(),
			...allDeTaxonomySlugs(),
			...allChListingSlugs(),
		]);
		expect([...allPlListingSlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allPlListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isPlListingSlug(slug)).toBe(true);
		}
		for (const segment of PL_RESERVED_SEGMENTS) expect(isPlListingSlug(segment)).toBe(false);
		expect(isPlListingSlug("lekarna")).toBe(false);
		expect(plProfessionOfListingSlug("szpitale")).toBe(PL_HOSPITAL);
		expect(plProfessionOfListingSlug("stomatologia")).toBe(PL_DENTAL);
		expect(plProfessionOfListingSlug("poradnie-kardiologiczne")).toBeUndefined();
	});
});

describe("the kind of a place of a Polish establishment (issue #283)", () => {
	const kind = (professionCode: string, specialtyCode: string | null = null) => ({
		professionCode,
		specialtyCode,
	});
	// The cells of a laboratory network, of a hospital and of a care home, all places together.
	const NETWORK = ["0010", "7100", "7110"];
	const HOSPITAL = ["1100", "3112", "4000", "4902", "6000"];
	const CARE_HOME = ["1300", "5000"];

	it("keeps an inpatient establishment's kind where none of its cells is an inpatient one", () => {
		// A 24-hour rehabilitation centre the register files with outpatient codes only.
		expect(classifyPlSite("2", ["1300"], ["1300", "7100"])).toEqual(kind(PL_RESIDENTIAL));
		expect(classifyPlSite("1", ["7100"], ["1100", "7100"])).toEqual(kind(PL_HOSPITAL));
	});

	it("reads a place from its own cells", () => {
		// A laboratory network's collection point, and its one GP clinic.
		expect(classifyPlSite("3", ["7110"], NETWORK)).toEqual(kind(PL_DIAGNOSTICS));
		expect(classifyPlSite("3", ["0010", "7100"], NETWORK)).toEqual(kind(PL_PRIMARY_CARE));
		// A hospital's wards are a hospital; its clinic in another town is a clinic.
		expect(classifyPlSite("1", ["4000", "4902"], HOSPITAL)).toEqual(kind(PL_HOSPITAL));
		expect(classifyPlSite("1", ["1100"], HOSPITAL)).toEqual(kind(PL_SPECIALIST, "kardiologia"));
		expect(classifyPlSite("1", ["6000"], HOSPITAL)).toEqual(kind(PL_SPA));
		// A care home's clinic is a clinic; its ward is a care home.
		expect(classifyPlSite("2", ["1300"], CARE_HOME)).toEqual(kind(PL_REHABILITATION));
		expect(classifyPlSite("2", ["5000"], CARE_HOME)).toEqual(kind(PL_LONG_TERM_CARE));
	});

	it("leaves out a place nobody visits, whatever its establishment", () => {
		// The ambulance base of the hospital in Elbląg, in Pasłęk.
		expect(classifyPlSite("1", ["3112"], HOSPITAL)).toMatchObject({ professionCode: null });
		expect(classifyPlSite("1", ["3112", "9240"], HOSPITAL)).toMatchObject({ professionCode: null });
		expect(classifyPlSite("3", ["0040"], NETWORK)).toMatchObject({ professionCode: null });
		expect(classifyPlSite("3", ["8000"], NETWORK)).toMatchObject({ professionCode: null });
		// An emergency team at the hospital's own address does not make its wards less of one.
		expect(classifyPlSite("1", ["3112", "4000"], HOSPITAL)).toEqual(kind(PL_HOSPITAL));
		// No cell read: the establishment's own kind.
		expect(classifyPlSite("1", [], HOSPITAL)).toEqual(kind(PL_HOSPITAL));
	});

	it("gives an outpatient establishment the kind most of its places are", () => {
		const points = Array.from({ length: 830 }, () => kind(PL_DIAGNOSTICS));
		expect(
			plEstablishmentKindOfSites("3", kind(PL_PRIMARY_CARE), [kind(PL_PRIMARY_CARE), ...points]),
		).toEqual(kind(PL_DIAGNOSTICS));
		// Its own kind among the most frequent: its own. A tie its places do not share: the first
		// place's, so the page is in one of its listings (a multi-field clinic of two addresses).
		expect(
			plEstablishmentKindOfSites("3", kind(PL_SPECIALIST), [
				kind(PL_SPECIALIST, "kardiologia"),
				kind(PL_SPECIALIST, "neurologia"),
			]),
		).toEqual(kind(PL_SPECIALIST, "kardiologia"));
		expect(
			plEstablishmentKindOfSites("3", kind(PL_DENTAL), [kind(PL_DENTAL), kind(PL_DIAGNOSTICS)]),
		).toEqual(kind(PL_DENTAL));
		// A hospital with clinics in other towns stays a hospital.
		expect(
			plEstablishmentKindOfSites("1", kind(PL_HOSPITAL), [
				kind(PL_HOSPITAL),
				kind(PL_SPECIALIST, "kardiologia"),
				kind(PL_SPECIALIST, "kardiologia"),
			]),
		).toEqual(kind(PL_HOSPITAL));
	});
});

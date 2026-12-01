import { describe, expect, it } from "vitest";
import {
	BE_FIXTURE_MUNICIPALITIES,
	BE_FIXTURE_WALLOON_DATE,
	FLEMISH_SITES,
	flemishCollection,
	geonamesExtract,
	NEVER_READ,
	postcodesFile,
	WALLOON_HOMES,
	walloonCsv,
	walloonRecords,
} from "../../../fixtures/generate-be";
import { checkBePlaces, checkBeSource } from "../../guards";
import { buildBeBatch } from "../../merge-be";
import { cobrhaNumber, displayCase, parseFlanders, siteKey, siteName } from "./flanders";
import {
	bePlaceNameRows,
	buildBeLocator,
	buildBePlacementIndex,
	buildBePlaceRows,
	placeBeFacility,
} from "./places";
import {
	isHomeAddress,
	parseWallonia,
	spwNumber,
	streetKey,
	walloonName,
	walloonStreet,
} from "./wallonia";

const locator = buildBeLocator({
	date: "2026-11-30",
	geonames: geonamesExtract(),
	postcodes: postcodesFile(),
});
const index = buildBePlacementIndex(locator);
const flanders = parseFlanders(JSON.stringify(flemishCollection()));
const wallonia = parseWallonia(walloonCsv());

describe("Flanders' care facilities", () => {
	it("reads the facility's CoBRHA number from its record's link", () => {
		expect(cobrhaNumber("https://publiek.departementzorg.be/Cobrha/hcoid/WVG_VAZG10265")).toBe(
			"10265",
		);
		expect(cobrhaNumber("https://publiek.departementzorg.be/Cobrha/hcoid/WVG_VAZG200201")).toBe(
			"200201",
		);
		expect(cobrhaNumber("https://example.org/")).toBeNull();
		expect(cobrhaNumber(null)).toBeNull();
	});

	it("names a site as a page prints it", () => {
		expect(displayCase("WZC DE POPULIER GERAARDSBERGEN")).toBe("WZC De Populier Geraardsbergen");
		expect(displayCase("AZH SINT-DIMPNA")).toBe("AZH Sint-Dimpna");
		expect(displayCase("TV VERPLEGING VAN DYCK HERENTALS")).toBe(
			"TV Verpleging van Dyck Herentals",
		);
		expect(displayCase("WZC Acropolys")).toBe("WZC Acropolys");
		expect(siteName("Centrum voor Geestelijke Gezondheidszorg", "CGG Zuid-Oost-Vlaanderen")).toBe(
			"CGG Zuid-Oost-Vlaanderen",
		);
		expect(siteName("Campus Elim", "Psychiatrisch Ziekenhuis Bethanië")).toBe(
			"Psychiatrisch Ziekenhuis Bethanië, Campus Elim",
		);
		expect(siteName("campus Oudebaan", "Zorggroep Sint-Kamillus")).toBe(
			"Zorggroep Sint-Kamillus, Campus Oudebaan",
		);
		expect(siteName("", "AZ Voorbeeld")).toBe("AZ Voorbeeld");
	});

	it("keys a site of a facility with several by its kind and address, the same every run", () => {
		expect(siteKey("BE_HOSPITAL", "9000", "Proefveldlaan 1")).toMatch(/^s[0-9a-f]{6}$/);
		expect(siteKey("BE_HOSPITAL", "9000", "Proefveldlaan 1")).toBe(
			siteKey("BE_HOSPITAL", "9000", "PROEFVELDLAAN, 1"),
		);
		expect(siteKey("BE_HOSPITAL", "9000", "Proefveldlaan 1")).not.toBe(
			siteKey("BE_PSYCHIATRIC_HOSPITAL", "9000", "Proefveldlaan 1"),
		);
	});

	it("reads the kinds listed, one page per site, and leaves the others out", () => {
		expect(flanders.quarantined).toEqual([]);
		expect(flanders.skipped["kind not listed"]).toBe(106);
		expect(flanders.skipped["same site"]).toBe(1);
		const hospital = flanders.rows.filter((row) => row.nationalId.startsWith("99901"));
		expect(hospital.map((row) => row.name).sort()).toEqual([
			"AZ Voorbeeld, Campus Proefveld",
			"AZ Voorbeeld, Campus Voorbeeldhof",
		]);
		expect(hospital.every((row) => /^99901s[0-9a-f]{6}$/.test(row.nationalId))).toBe(true);
		const single = flanders.rows.find((row) => row.nationalId === "99902");
		expect(single).toMatchObject({
			idScheme: "BE-VAZG",
			professionCode: "BE_HOSPITAL",
			street: "Proefstraat 49",
			postcode: "3000",
			phone: null,
		});
		const box = flanders.rows.find((row) => row.name === "CGG Voorbeeldregio - locatie Hasselt");
		expect(box?.street).toBe("Proefweg 22 bus 3");
		expect(flanders.counters.withPoint).toBe(flanders.rows.length);
		expect(flanders.counters.kinds.BE_CARE_HOME).toBe(103);
		expect(flanders.counters.kinds.BE_HOME_NURSING).toBe(2);
	});

	it("refuses a file that is not the list", () => {
		expect(() => parseFlanders("[]")).toThrow(/feature collection/);
		expect(() => parseFlanders('{"type":"FeatureCollection","features":[]}')).toThrow(/no feature/);
	});
});

describe("Wallonia's establishments for older people", () => {
	it("reads the care homes only, by their SPW number, under the name the list gives", () => {
		expect(spwNumber("MR/193088113")).toBe("193088113");
		expect(spwNumber("193088113")).toBeNull();
		expect(walloonName("Résidence des Saules (MR)")).toBe("Résidence des Saules");
		expect(walloonStreet("Rue de Morialmé, 62")).toBe("Rue de Morialmé 62");
		expect(wallonia.quarantined).toEqual([]);
		expect(wallonia.skipped).toEqual({
			"service flats": 27,
			"day centre": 27,
			"site at its home's address": 1,
		});
		expect(wallonia.rows).toHaveLength(62);
		expect(wallonia.rows.every((row) => row.professionCode === "BE_CARE_HOME")).toBe(true);
	});

	it("keeps a landline, never a mobile, and never reads a person's name or e-mail", () => {
		const liege = wallonia.rows.find((row) => row.nationalId === "162063901");
		expect(liege).toMatchObject({ phone: "+3242345678", municipalityCode: "62063" });
		expect(wallonia.rows.find((row) => row.nationalId === "192094902")?.phone).toBeNull();
		const text = JSON.stringify(wallonia.rows);
		for (const word of NEVER_READ) expect(text).not.toContain(word);
	});

	it("keeps a home without a point, for its municipality's centre", () => {
		const home = wallonia.rows.find((row) => row.nationalId === "193088904");
		expect(home).toMatchObject({ longitude: null, latitude: null });
		expect(wallonia.counters.withPoint).toBe(61);
	});

	it("reads ODWB's JSON export of the same list as the Public Service's CSV", () => {
		const json = parseWallonia(JSON.stringify(walloonRecords()));
		expect(json.rows).toEqual(wallonia.rows);
		expect(json.mergedInto).toEqual(wallonia.mergedInto);
		expect(json.listDate).toBe(wallonia.listDate);
	});

	it("dates the list by its records' extraction", () => {
		expect(wallonia.listDate).toBe(BE_FIXTURE_WALLOON_DATE);
	});

	it("merges a home's site at the home's own address into the home, and keeps a site elsewhere", () => {
		expect(wallonia.mergedInto).toEqual([{ nationalId: "162063906", into: "162063901" }]);
		expect(wallonia.rows.some((row) => row.nationalId === "162063906")).toBe(false);
		expect(wallonia.rows.find((row) => row.nationalId === "192094907")).toMatchObject({
			name: "Home Exemple Sainte-Anne - Site 2",
			street: "Rue du Second Site 7",
			phone: null,
		});
	});

	it("tells a home's own address by its street or its point", () => {
		expect(streetKey("Grand'Route 274")).toBe(streetKey("Grand Route 274"));
		expect(streetKey("Rue de l'Hôpital 19")).toBe("ruedelhopital19");
		const home = {
			source: "wallonie" as const,
			lineNo: 1,
			idScheme: "BE-AVIQ" as const,
			nationalId: "152011800",
			professionCode: "BE_CARE_HOME",
			name: "Les Jours Heureux",
			street: "Rue des Chevaliers du Travail 89",
			postcode: "6042",
			municipalityCode: "52011",
			longitude: 4.462232,
			latitude: 50.435757,
			phone: null,
		};
		const site = { ...home, nationalId: "152011118", street: "Rue du Chevalier du Travail 89" };
		expect(isHomeAddress(site, home)).toBe(true);
		// The same point but another postcode, or another street 140 m away: another place.
		expect(isHomeAddress({ ...site, postcode: "6040" }, home)).toBe(false);
		expect(
			isHomeAddress(
				{ ...site, street: "Rue de l'Hospice 11", longitude: 4.4634, latitude: 50.4368 },
				home,
			),
		).toBe(false);
		expect(isHomeAddress({ ...site, longitude: null, latitude: null }, home)).toBe(false);
	});

	it("refuses a file that is not the list", () => {
		expect(() => parseWallonia("{}")).toThrow(/older people/);
		expect(() => parseWallonia("[]")).toThrow(/no record/);
		expect(() => parseWallonia("A;B\n1;2\n")).toThrow(/SPW_ID/);
	});
});

describe("Belgium's places", () => {
	it("are GeoNames' municipalities under their NIS code, Brussels' and the German-speaking Community's named as they are", () => {
		expect(locator.municipalities).toHaveLength(BE_FIXTURE_MUNICIPALITIES.length);
		const name = (code: string) => locator.municipalities.find((unit) => unit.code === code)?.name;
		expect(name("21004")).toBe("Bruxelles / Brussel");
		expect(name("21009")).toBe("Ixelles / Elsene");
		expect(name("44021")).toBe("Gent");
		expect(name("63023")).toBe("Eupen");
		expect(locator.municipalities.find((unit) => unit.code === "44021")?.province).toBe("40000");
		// Every postcode's locality is in the municipality of its nearest populated place.
		const heule = locator.localities.find((locality) => locality.name === "Heule");
		expect(heule).toMatchObject({ municipality: "34022" });
		expect(locator.localities.find((locality) => locality.postcode === "6687")?.municipality).toBe(
			"82039",
		);
	});

	it("become departments and communes, each commune with its postcodes", () => {
		const rows = buildBePlaceRows(locator, []);
		const departments = rows.filter((row) => row.kind === "department");
		expect(departments).toHaveLength(11);
		expect(departments.find((row) => row.code === "04000")?.slug).toBe(
			"bruxelles-capitale-brussel-hoofdstad",
		);
		const brussels = rows.find((row) => row.kind === "commune" && row.code === "21004");
		expect(brussels).toMatchObject({
			slug: "bruxelles-brussel",
			department_code: "04000",
			postcodes: ["1000", "1020"],
		});
		expect(rows.find((row) => row.code === "34022")?.postcodes).toEqual(["8500", "8501"]);
		// A renamed place keeps its former slug as an alias.
		const renamed = buildBePlaceRows(locator, [
			{ kind: "commune", code: "44021", name: "Gand", slug: "gand", departmentCode: "40000" },
		]);
		expect(renamed.find((row) => row.code === "44021")).toMatchObject({
			slug: "gent",
			previous_slug: "gand",
		});
	});

	it("are found by their localities' names and by each of Brussels' two names", () => {
		const names = bePlaceNameRows(locator);
		expect(names).toContainEqual({ kind: "commune", code: "21004", name: "Bruxelles", lang: "fr" });
		expect(names).toContainEqual({ kind: "commune", code: "21004", name: "Brussel", lang: "nl" });
		expect(names).toContainEqual({
			kind: "commune",
			code: "11002",
			name: "Borgerhout",
			lang: null,
		});
		expect(names).toContainEqual({ kind: "commune", code: "21004", name: "Laeken", lang: null });
	});
});

describe("placing a Belgian place of care", () => {
	it("takes the list's NIS code when it is current, else the postcode, else the point", () => {
		expect(
			placeBeFacility(
				{ municipalityCode: "62063", postcode: "4000", longitude: null, latitude: null },
				index,
			),
		).toEqual({ code: "62063", placedBy: "code" });
		// Bastogne's former code (merged in 2025): its postcode's municipality.
		expect(
			placeBeFacility(
				{ municipalityCode: "82003", postcode: "6600", longitude: 5.72, latitude: 50.0 },
				index,
			),
		).toEqual({ code: "82039", placedBy: "postcode" });
		// A section's postcode (Heule): its municipality, Kortrijk.
		expect(
			placeBeFacility(
				{ municipalityCode: null, postcode: "8501", longitude: 3.24, latitude: 50.84 },
				index,
			),
		).toEqual({ code: "34022", placedBy: "postcode" });
		// An unknown postcode: the nearest locality's municipality, within about 15 km.
		expect(
			placeBeFacility(
				{ municipalityCode: null, postcode: "9999", longitude: 3.73, latitude: 51.06 },
				index,
			),
		).toEqual({ code: "44021", placedBy: "point" });
		expect(
			placeBeFacility(
				{ municipalityCode: null, postcode: "9999", longitude: null, latitude: null },
				index,
			),
		).toBeNull();
	});

	it("places every fixture site, at its list's point but one", () => {
		const batch = buildBeBatch([flanders, wallonia], index);
		expect(batch.placement.unplaced).toBe(0);
		expect(batch.placement.centre).toBe(1);
		expect(batch.people).toHaveLength(flanders.rows.length + wallonia.rows.length);
		const laken = batch.sites.find((site) => site.source_key === "99908");
		expect(laken?.place_code).toBe("21004");
		const borgerhout = batch.sites.find((site) => site.source_key === "99909");
		expect(borgerhout?.place_code).toBe("11002");
		const plateau = WALLOON_HOMES.find((home) => home.spw === "MR/182003903");
		expect(batch.sites.find((site) => site.source_key === "182003903")?.place_code).toBe(
			plateau?.at,
		);
		expect(batch.people.find((person) => person.national_id === "162063901")).toMatchObject({
			listing_slug: "woonzorgcentra",
			slug: "residence-exemple-des-saules-w162063901",
		});
		expect(FLEMISH_SITES.length).toBeGreaterThan(10);
	});
});

describe("the Belgian guards", () => {
	it("floor each list, and block a list that changed too much since the last run", () => {
		const current = { lines: 5_516, rows: 1_158, people: 1_158, quarantined: 0, bytes: 10_000_000 };
		expect(checkBeSource("vlaanderen", current, null).every((check) => check.ok)).toBe(true);
		const truncated = checkBeSource("vlaanderen", { ...current, rows: 900 }, current);
		expect(truncated.find((check) => check.name === "vlaanderen.facilities")).toMatchObject({
			ok: false,
			approvable: true,
		});
		const empty = checkBeSource("wallonie", { ...current, lines: 10, rows: 5 }, null);
		expect(
			empty.filter((check) => !check.ok && !check.approvable).map((check) => check.name),
		).toEqual(["wallonie.lines", "wallonie.rows"]);
		expect(
			checkBePlaces({ atPoint: 1_737, centre: 4, unplaced: 0 }).every((check) => check.ok),
		).toBe(true);
		expect(checkBePlaces({ atPoint: 100, centre: 4, unplaced: 50 })[0]?.ok).toBe(false);
	});
});

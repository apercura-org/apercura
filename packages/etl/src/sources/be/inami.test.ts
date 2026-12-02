import { describe, expect, it } from "vitest";
import {
	flemishCollection,
	geonamesExtract,
	INAMI_ALL,
	inamiWorkbook,
	postcodesFile,
	walloonCsv,
} from "../../../fixtures/generate-be";
import { checkBePlaces, checkBeSource } from "../../guards";
import { writeXlsx } from "../../lib/xlsx";
import { buildBeBatch } from "../../merge-be";
import { parseFlanders } from "./flanders";
import { displayCase, inamiStreet, namesADoctor, parseInami } from "./inami";
import { type BeKnownPlace, matchCentres } from "./match";
import { buildBeLocator, buildBePlacementIndex, placeBeFacility, townNames } from "./places";
import type { BeFacility } from "./types";
import { parseWallonia } from "./wallonia";

const locator = buildBeLocator({
	date: "2026-11-30",
	geonames: geonamesExtract(),
	postcodes: postcodesFile(),
});
const index = buildBePlacementIndex(locator);
const inami = await parseInami(inamiWorkbook());

describe("INAMI's list of the maisons médicales", () => {
	it("reads each centre whose forfait covers general practice, and no note", async () => {
		expect(inami.lines).toBe(INAMI_ALL.length);
		expect(inami.rows).toHaveLength(INAMI_ALL.length - 2);
		expect(inami.quarantined).toEqual([]);
		expect(inami.skipped).toEqual({
			"no general practice in the forfait": 1,
			"named after a doctor": 1,
		});
		expect(inami.counters.kinds).toEqual({ BE_COMMUNITY_HEALTH_CENTRE: INAMI_ALL.length - 2 });
		expect(inami.rows[0]).toEqual({
			source: "inami",
			lineNo: 2,
			idScheme: "BE-RIZIV",
			nationalId: "89900101",
			professionCode: "BE_COMMUNITY_HEALTH_CENTRE",
			name: "Maison Médicale Exemple du Midi",
			street: "Rue de l'Exemple 12 / 3",
			postcode: "1000",
			municipalityCode: null,
			town: "BRUXELLES",
			longitude: null,
			latitude: null,
			phone: null,
		});
		expect(inami.rows.find((row) => row.nationalId === "89900404")).toMatchObject({
			name: "Medisch Huis Proefpraktijk",
			street: "Proeflaan 45 bus 2",
		});
	});

	it("quarantines a centre without a number or an address, and keeps one row per centre", async () => {
		const header = [
			"Nr - N°",
			"Nr - N°",
			"Naam - Nom",
			"Adres - Adresse",
			"Postnummer - Code postal",
			"Gemeente - Commune",
		];
		const result = await parseInami(
			writeXlsx([
				header,
				["8990010", "111", "Maison Médicale Courte", "Rue Courte 1", "1000", "Bruxelles"],
				["89900202", "111", "Maison Médicale Sans Adresse", "", "1000", "Bruxelles"],
				["89900303", "111", "Maison Médicale Une", "Rue Une 1", "1000", "Bruxelles"],
				["89900303", "111", "Maison Médicale Une", "Rue Une 1", "1000", "Bruxelles"],
			]),
		);
		expect(result.rows.map((row) => row.nationalId)).toEqual(["89900303"]);
		expect(result.quarantined.map((line) => line.reason)).toEqual([
			"no INAMI number",
			"no address",
		]);
		expect(result.skipped).toEqual({ "same centre": 1 });
	});

	it("refuses a workbook that is not the list", async () => {
		await expect(
			parseInami(
				writeXlsx([
					["a", "b"],
					["1", "2"],
				]),
			),
		).rejects.toThrow(/no header/);
		await expect(
			parseInami(
				writeXlsx([
					[
						"Nr - N°",
						"Nr - N°",
						"Naam - Nom",
						"Adres - Adresse",
						"Postnummer - Code postal",
						"Gemeente - Commune",
					],
				]),
			),
		).rejects.toThrow(/no centre/);
	});

	it("prints a name or street in capitals in mixed case, with its accents and little words", () => {
		expect(displayCase("MAISON MEDICALE DU MIDI")).toBe("Maison Médicale du Midi");
		expect(displayCase("MAISON MEDICALE DE LA THYLE")).toBe("Maison Médicale de la Thyle");
		expect(displayCase("MAISON MEDICALE LE BRASERO")).toBe("Maison Médicale Le Brasero");
		expect(displayCase("MAISON MEDICALE D'ANGLEUR")).toBe("Maison Médicale d'Angleur");
		expect(displayCase("MAISON MEDICALE SAMBR'SANTE")).toBe("Maison Médicale Sambr'Santé");
		expect(displayCase("MAISON MEDICALE S.A.M")).toBe("Maison Médicale S.A.M");
		expect(displayCase("WIJKGEZONDHEIDSCENTRUM 'T VLOT")).toBe("Wijkgezondheidscentrum 't Vlot");
		expect(displayCase("WIJKGEZONDHEIDSCENTRUM HEIST-OP-DEN-BERG")).toBe(
			"Wijkgezondheidscentrum Heist-op-den-Berg",
		);
		expect(displayCase("WIJKGEZONDHEIDSCENTRUM DE BRUGGEN")).toBe(
			"Wijkgezondheidscentrum De Bruggen",
		);
		expect(displayCase("ÄRZTEHAUS KLOSTERSTRASSE - PRAXIS FÜR ALLGEMEINMEDIZIN")).toBe(
			"Ärztehaus Klosterstrasse - Praxis für Allgemeinmedizin",
		);
		// Mixed case is the list's own: kept.
		expect(displayCase("Maison médicale Dispens'air")).toBe("Maison médicale Dispens'air");
		expect(inamiStreet("rue du Midi  165 / 5")).toBe("Rue du Midi 165 / 5");
		expect(inamiStreet("Rue de l'Eglise Saint-Martin, 55")).toBe("Rue de l'Eglise Saint-Martin 55");
		expect(inamiStreet("KORTE KLARENSTRAAT 9A")).toBe("Korte Klarenstraat 9A");
		expect(inamiStreet("AVENUE ALBERT 1er 131")).toBe("Avenue Albert 1er 131");
	});

	it("tells a centre named after a doctor by title", () => {
		expect(namesADoctor("Cabinet Médical Dr Massoz")).toBe(true);
		expect(namesADoctor("CENTRE MEDICAL INTEGRE DR RIZZO")).toBe(true);
		expect(namesADoctor("Dokterspraktijk De Linde")).toBe(false);
		expect(namesADoctor("Maison Médicale Drapeau")).toBe(false);
	});
});

describe("placing a centre of INAMI's list", () => {
	it("takes the municipality its town names when several share its postcode", () => {
		const shared = {
			...index,
			byPostcode: new Map([...index.byPostcode, ["9999", new Set(["44021", "34022"])]]),
			townsByPostcode: new Map([
				...index.townsByPostcode,
				[
					"9999",
					new Map([
						["gent", "44021"],
						["heule", "34022"],
					]),
				],
			]),
		};
		const centre = { municipalityCode: null, postcode: "9999", longitude: null, latitude: null };
		expect(placeBeFacility({ ...centre, town: "HEULE" }, shared)).toEqual({
			code: "34022",
			placedBy: "town",
		});
		// A town the list qualifies: either of its names.
		expect(placeBeFacility({ ...centre, town: "ELDERS (Heule)" }, shared)?.code).toBe("34022");
		expect(townNames("LEDEBERG - GENT")).toEqual(["ledeberg gent", "ledeberg", "gent"]);
		// No town to tell them apart: the first by code, as before.
		expect(placeBeFacility({ ...centre, town: "Elders" }, shared)?.placedBy).toBe("postcode");
		// Brussels' two names both name the City of Brussels.
		expect(index.townsByPostcode.get("1000")?.get("brussel")).toBe("21004");
		expect(index.townsByPostcode.get("1000")?.get("bruxelles")).toBe("21004");
	});
});

describe("matching INAMI's centres against the regional lists' places", () => {
	const centre = (nationalId: string, name: string, street: string, postcode = "9000") =>
		({
			source: "inami",
			lineNo: 1,
			idScheme: "BE-RIZIV",
			nationalId,
			professionCode: "BE_COMMUNITY_HEALTH_CENTRE",
			name,
			street,
			postcode,
			municipalityCode: null,
			longitude: null,
			latitude: null,
			phone: null,
		}) satisfies BeFacility;
	const place = (nationalId: string, name: string, street: string, postcode = "9000") =>
		({
			idScheme: "BE-VAZG",
			nationalId,
			name,
			street,
			postcode,
			siteSource: "be-vazg-zorg",
			siteKey: nationalId,
		}) satisfies BeKnownPlace;

	it("matches the same name and address only, without case, accents or punctuation", () => {
		const matching = matchCentres(
			[
				centre("89900001", "WIJKGEZONDHEIDSCENTRUM DE KAAI", "Maïsstraat, 380"),
				centre("89900002", "Wijkgezondheidscentrum De Kaai", "Maïsstraat 382"),
				centre("89900003", "WGC De Kaai", "Maïsstraat 380"),
				centre("89900004", "Wijkgezondheidscentrum De Kaai", "Maïsstraat 380", "9040"),
			],
			[place("99001", "Wijkgezondheidscentrum de Kaai", "Maisstraat 380")],
		);
		expect(matching.matched.map((match) => match.centre.nationalId)).toEqual(["89900001"]);
		expect(matching.matched[0]?.place.nationalId).toBe("99001");
		// Another number, another name, another postcode: three pages of their own.
		expect(matching.own.map((row) => row.nationalId)).toEqual(["89900002", "89900003", "89900004"]);
		expect(matching.ambiguous).toEqual([]);
	});

	it("gives nothing when a centre matches several places, or a place several centres", () => {
		const matching = matchCentres(
			[
				centre("89900001", "Medisch Huis Twee", "Tweestraat 2"),
				centre("89900002", "Medisch Huis Een", "Eenstraat 1"),
				centre("89900003", "Medisch Huis Een", "Eenstraat 1"),
			],
			[
				place("99001", "Medisch Huis Twee", "Tweestraat 2"),
				place("99002", "Medisch Huis Twee", "Tweestraat 2"),
				place("99003", "Medisch Huis Een", "Eenstraat 1"),
				// The same place given twice (by the run and by the directory) is one place.
				place("99003", "Medisch Huis Een", "Eenstraat 1"),
			],
		);
		expect(matching.matched).toEqual([]);
		expect(matching.own).toEqual([]);
		expect(matching.ambiguous.map((row) => row.nationalId)).toEqual([
			"89900001",
			"89900002",
			"89900003",
		]);
	});

	it("builds the run's batch: own pages, a credit on the matched place, nothing for the ambiguous", async () => {
		const flanders = parseFlanders(JSON.stringify(flemishCollection()));
		const wallonia = parseWallonia(walloonCsv());
		const batch = buildBeBatch([inami, flanders, wallonia], index);
		expect(batch.matching).toEqual({ centres: 159, own: 156, matched: 1, ambiguous: 2 });
		expect(batch.placement).toMatchObject({ withoutPoint: 159, unplaced: 1, centre: 1 });
		const centres = batch.people.filter(
			(person) => person.id_scheme === "BE-RIZIV" && !person.national_id.startsWith("8995"),
		);
		expect(centres.map((person) => person.national_id).sort()).toEqual([
			"89900101",
			"89900202",
			"89900303",
			"89900404",
			"89900505",
			"89900606",
		]);
		expect(centres[0]).toMatchObject({
			listing_slug: "wijkgezondheidscentra",
			slug: "maison-medicale-exemple-du-midi-r89900101",
		});
		expect(batch.sites.find((site) => site.source_key === "89900101")).toMatchObject({
			source: "be-inami-mm",
			place_code: "21004",
			longitude: null,
		});
		// The Flemish home nursing service is the matched centre: INAMI's credit at its site.
		expect(
			batch.activities.filter(
				(activity) => activity.source === "be-inami-mm" && activity.id_scheme !== "BE-RIZIV",
			),
		).toEqual([
			{
				source: "be-inami-mm",
				source_key: "89900909@BE-VAZG:99906",
				id_scheme: "BE-VAZG",
				national_id: "99906",
				site_source: "be-vazg-zorg",
				site_key: "99906",
			},
		]);
		expect(batch.merged).toContainEqual({
			id_scheme: "BE-RIZIV",
			national_id: "89900909",
			into_id_scheme: "BE-VAZG",
			into_national_id: "99906",
		});
		// A place of a list the run leaves out is matched too, from the directory.
		const without = buildBeBatch([inami], index, [
			{
				idScheme: "BE-VAZG",
				nationalId: "99906",
				name: "Thuisverpleging Voorbeeldzorg",
				street: "Zorgstraat 54",
				postcode: "8790",
				siteSource: "be-vazg-zorg",
				siteKey: "99906",
			},
		]);
		expect(without.matching).toMatchObject({ matched: 1, own: 158 });
	});
});

describe("the guards on INAMI's list", () => {
	it("floor the list, and never count a centre without a point as unlocated", () => {
		const current = { lines: 286, rows: 283, people: 283, quarantined: 0, bytes: 30_148 };
		expect(checkBeSource("inami", current, null).every((check) => check.ok)).toBe(true);
		expect(
			checkBeSource("inami", { ...current, lines: 20, rows: 20 }, null)
				.filter((check) => !check.ok)
				.map((check) => check.name),
		).toEqual(["inami.lines", "inami.rows"]);
		const checks = checkBePlaces({ atPoint: 1_737, centre: 4, withoutPoint: 283, unplaced: 1 });
		expect(checks.every((check) => check.ok)).toBe(true);
		expect(checks[1]?.detail).toBe("1737 of 1741 places of care at their list's point (99.77%)");
	});
});

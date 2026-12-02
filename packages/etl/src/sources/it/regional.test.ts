import {
	IT_ADDICTION,
	IT_FAMILY_COUNSELLING,
	IT_HOSPICE,
	IT_LAB,
	IT_MENTAL_HEALTH,
	IT_NURSING_HOME,
	IT_OUT_OF_HOURS,
	IT_OUTPATIENT,
	IT_REHABILITATION,
} from "@apercura/core/taxonomy";
import { describe, expect, it } from "vitest";
import { farmacieCsv, postiLettoCsv } from "../../../fixtures/generate-it";
import {
	bolzanoJson,
	calabriaCsv,
	lombardiaCsv,
	piemonteResidenzeCsv,
	piemonteStruttureCsv,
	toscanaCsv,
	trentoCsv,
} from "../../../fixtures/generate-it-regional";
import { enrichItPlaces, nameKey, sameName, sameStreet } from "./enrich";
import { parseFarmacie, parsePostiLetto } from "./ministry";
import { regionalNameIt } from "./names";
import {
	calabriaKind,
	calabriaTown,
	parseBolzano,
	parseCalabria,
	parseLombardiaRicoveri,
	parsePiemonteResidenze,
	parsePiemonteStrutture,
	parseToscanaFarmacie,
	parseTrento,
	piemontePublicKind,
	regionalPhone,
	trentoKind,
} from "./regional";

const OPTIONS = { asOf: "2026-12-02", registerCoordinates: false };

describe("the regional lists' kinds of place (#331)", () => {
	it("reads Piemonte's public structures by their STS.11 type and name", () => {
		const kind = (name: string, type: string) => piemontePublicKind(name, type)?.profession;
		expect(kind("CONS.FAM.PED. - CASTELLETTO T.", "ALTRO TIPO STRUTTURA")).toBe(
			IT_FAMILY_COUNSELLING,
		);
		expect(kind("SER.D CEVA", "ALTRO TIPO STRUTTURA")).toBe(IT_ADDICTION);
		expect(kind("N.P.I. CAVEZZALE", "ALTRO TIPO STRUTTURA")).toBe(IT_MENTAL_HEALTH);
		expect(kind("GUARDIA MEDICA DI CHIERI", "ALTRO TIPO STRUTTURA")).toBe(IT_OUT_OF_HOURS);
		expect(kind("CASA DELLA COMUNITA' DI GRUGLIASCO", "CASA DELLA COMUNITA'")).toBe(IT_OUTPATIENT);
		expect(kind("POLIAMBULATORIO - OULX", "AMBULATORIO/LABORATORIO")).toBe(IT_OUTPATIENT);
		expect(kind("CENTRO PRELIEVI COLLEGNO", "AMBULATORIO/LABORATORIO")).toBe(IT_LAB);
		expect(kind("R.S.A. - SPALATO", "RESIDENZIALE")).toBe(IT_NURSING_HOME);
		expect(kind("HOSPICE ONCOLOGICO", "RESIDENZIALE")).toBe(IT_HOSPICE);
		expect(kind("CENTRO DIURNO DI SALUTE MENTALE DI MONCALIERI", "SEMIRESIDENZIALE")).toBe(
			IT_MENTAL_HEALTH,
		);
		// No patient's way in, or the home of vulnerable people.
		for (const [name, type] of [
			["SERVIZIO VETERINARIO - DOMODOSSOLA", "ALTRO TIPO STRUTTURA"],
			["DIP. PREV. - S.I.S.P. CEVA", "ALTRO TIPO STRUTTURA"],
			["MEDICINA LEGALE - OVADA", "ALTRO TIPO STRUTTURA"],
			["CENTRALE OPERATIVA 112 -118 DI GRUGLIASCO", "ALTRO TIPO STRUTTURA"],
			["SERD C/O CASA CIRCONDARIALE", "ALTRO TIPO STRUTTURA"],
			["AMBULATORIO ANAG. CANINA - S. ANTONINO DI SUSA", "AMBULATORIO/LABORATORIO"],
			["DSM - GA PELLICO SRP 3.3", "RESIDENZIALE"],
			["GRUPPO APPARTAMENTO VIA PIRANDELLO SETTIMO", "RESIDENZIALE"],
			["CENTRO DIURNO ALZHEIMER (CDDCA), VOLPIANO", "SEMIRESIDENZIALE"],
			["CURE DOMICILIARI - BACENO", "ALTRO TIPO STRUTTURA"],
		] as const) {
			expect(piemontePublicKind(name, type)).toBeNull();
		}
	});

	it("reads Trento's structures by their kinds of care", () => {
		const kind = (name: string, type: string, codes: string[]) =>
			trentoKind(name, type, new Set(codes))?.profession ?? null;
		expect(kind("RSA TESERO", "STRUTTURA RESIDENZIALE", ["S09"])).toBe(IT_NURSING_HOME);
		expect(kind("CENTRO DIURNO ANZIANI", "STRUTTURA SEMIRESIDENZIALE", ["S09"])).toBeNull();
		expect(kind("CONSULTORIO CAVALESE", "ALTRO TIPO DI STRUTTURA TERRITORIALE", ["S04"])).toBe(
			IT_FAMILY_COUNSELLING,
		);
		expect(kind("SER.T", "ALTRO TIPO DI STRUTTURA TERRITORIALE", ["S06"])).toBe(IT_ADDICTION);
		expect(kind("COMUNITA' TERAPEUTICA", "STRUTTURA RESIDENZIALE", ["S06"])).toBeNull();
		expect(kind("RESIDENZA PSICHIATRICA", "STRUTTURA RESIDENZIALE", ["S05"])).toBeNull();
		expect(kind("POLIAMBULATORIO DI PREDAZZO", "AMBULATORIO E LABORATORIO", ["S01", "S02"])).toBe(
			IT_OUTPATIENT,
		);
		expect(kind("LABORATORIO DRUSO", "AMBULATORIO E LABORATORIO", ["S03"])).toBe(IT_LAB);
		expect(kind("RSA PERGINE - AMB. FKT", "AMBULATORIO E LABORATORIO", ["S01"])).toBe(
			IT_REHABILITATION,
		);
		expect(kind("HOSPICE MORI", "STRUTTURA RESIDENZIALE", ["S10"])).toBe(IT_HOSPICE);
		expect(
			kind("TERME DI RABBI S.R.L.", "ALTRO TIPO DI STRUTTURA TERRITORIALE", ["S08"]),
		).toBeNull();
	});

	it("reads Calabria's register by its types, a casa di cura being the ministry's", () => {
		expect(calabriaKind("RETE LAC", "Laboratorio Analisi")).toMatchObject({ profession: IT_LAB });
		expect(
			calabriaKind("STRUTTURA DI SPECIALISTICA AMBULATORIALE      ", "Studio Radiologico"),
		).toMatchObject({ profession: IT_OUTPATIENT });
		expect(calabriaKind("RESIDENZA SANITARIA ASSISTENZIALE PER ANZIANI  (R2)", "X")).toMatchObject({
			profession: IT_NURSING_HOME,
		});
		expect(calabriaKind("RESIDENZA SANITARIA ASSISTENZIALE PER DISABILI (RD4)", "X")).toBeNull();
		expect(calabriaKind("HOSPICE  (R1)", "X")).toMatchObject({ profession: IT_HOSPICE });
		expect(calabriaKind("Casa di Cura", "X")).toBe("clinic");
		expect(calabriaKind("ASSISTENZA DOMICILIARE INTEGRATA (ADI)", "X")).toBeNull();
		expect(calabriaTown("Gallico,      Reggio Calabria")).toEqual({
			city: "Reggio di Calabria",
			hamlet: "Gallico",
		});
		expect(calabriaTown("Cariati Marina")).toEqual({
			city: "Cariati",
			hamlet: "Marina di Cariati",
		});
		expect(calabriaTown("S. Giovanni in Fiore").city).toBe("San Giovanni in Fiore");
		expect(calabriaTown("Cosenza")).toEqual({ city: "Cosenza", hamlet: null });
	});
});

describe("the regional lists' names and phones", () => {
	it("writes out the abbreviations and leaves out a private facility's owner", () => {
		expect(regionalNameIt("CONS.FAM.PED. - CASTELLETTO T.", false).name).toBe(
			"Consultorio Familiare Pediatrico - Castelletto T.",
		);
		expect(regionalNameIt("SER.D. PROVA", false).name).toBe("SERD Prova");
		expect(regionalNameIt("Laboratorio Analisi Cliniche Dr. Rossi Mario s.r.l.", true)).toEqual({
			name: "Laboratorio Analisi Cliniche",
			stripped: true,
		});
		expect(regionalNameIt("CASA DI RIPOSO MONS. CRAVERI", false).name).toBe(
			"Casa di Riposo Mons. Craveri",
		);
	});

	it("keeps fixed lines and never a mobile number", () => {
		expect(regionalPhone("0541/928421")).toBe("+390541928421");
		expect(regionalPhone("0962 23971 - 3485150145")).toBe("+39096223971");
		expect(regionalPhone("335 8386323")).toBeNull();
		expect(regionalPhone("NULL")).toBeNull();
		expect(regionalPhone("")).toBeNull();
	});
});

describe("a strict match of a regional line to a ministry's place", () => {
	it("compares streets by their own words and house number", () => {
		expect(sameStreet("VIA BISENZIO, 262-266", "Via del Bisenzio, 262/266")).toBe(true);
		expect(sameStreet("VIA DON CARLO LUVINI,1", "VIA LUVINI 1")).toBe(true);
		expect(sameStreet("Via Lorenz Böhler 5", "Via L. Boehler, 5")).toBe(true);
		expect(sameStreet("VIA MONTALESE 615", "Via Montalese, 621")).toBe(false);
		expect(sameStreet("Via Roma 12", "Via Milano 12")).toBe(false);
		expect(sameStreet("Via Palagina", "Via Palagina, snc")).toBe(true);
		expect(sameStreet("Via Roma", "Via Roma, 3")).toBe(false);
	});

	it("compares names by their own words, without kind, company form or town", () => {
		expect([...nameKey("FARMACIA COMUNALE N.16 S.N.C.", "Firenze")]).toEqual(["16"]);
		expect(sameName("FARMACIA COMUNALE N.16", "Comunale N. 16", "Firenze")).toBe(true);
		expect(sameName("FARMACIA FEDELI", "Dr. Max Pisa Crispi", "Pisa")).toBe(false);
		expect(sameName("Ospedale Silandro", "Ospedale di Base di Silandro", "Silandro")).toBe(true);
	});

	it("gives phones and points on the fixtures' strict matches only", () => {
		const farmacie = parseFarmacie(farmacieCsv(), OPTIONS);
		const postiLetto = parsePostiLetto(postiLettoCsv(), OPTIONS);
		const results = [
			farmacie,
			postiLetto,
			parseToscanaFarmacie(toscanaCsv()),
			parseLombardiaRicoveri(lombardiaCsv()),
			parseBolzano(bolzanoJson()),
			parseTrento(trentoCsv()),
			parseCalabria(calabriaCsv()),
		];
		const stats = enrichItPlaces(results);
		expect(stats["toscana-farmacie"]).toMatchObject({
			byNameAndAddress: 2,
			ambiguous: 1,
			phones: 1,
		});
		expect(stats["lombardia-ricoveri"]).toMatchObject({ byCode: 2, phones: 2 });
		const phone = (id: string) =>
			[...farmacie.rows, ...postiLetto.rows].find((row) => row.nationalId === id)?.phone ?? null;
		expect(phone("9000016")).toBe("+390551234516");
		expect(phone("9000017")).toBeNull();
		expect(phone("9000018")).toBeNull();
		expect(phone("9000020")).toBeNull();
		expect(phone("990008")).toBe("+39021234008");
		expect(phone("990009")).toBe("+39021234009");
		expect(phone("990007")).toBeNull();
		// A list left out of the run: the places it gave phones to keep theirs.
		const again = [parseFarmacie(farmacieCsv(), OPTIONS)];
		enrichItPlaces(again, ["toscana-farmacie"], new Set(["farmacie:9000016"]));
		expect(again[0]?.rows.find((row) => row.nationalId === "9000016")).toMatchObject({
			keepPhone: true,
			credits: ["it-toscana-farmacie"],
		});
		expect(again[0]?.rows.find((row) => row.nationalId === "9000001")?.keepPhone).toBe(false);
		// A Tuscan pharmacy without a phone today stays without, crediting nothing.
		expect(again[0]?.rows.find((row) => row.nationalId === "9000017")).toMatchObject({
			keepPhone: false,
			credits: [],
		});
	});
});

describe("the regional lists' files", () => {
	it("parse the fixtures, leaving out what is no page", () => {
		expect(parsePiemonteStrutture(piemonteStruttureCsv()).skipped).toEqual({
			hospital: 1,
			"out of scope": 3,
		});
		const residences = parsePiemonteResidenze(piemonteResidenzeCsv());
		expect(residences.rows).toHaveLength(12);
		expect(residences.rows.find((row) => row.nationalId === "679001")?.name).toBe(
			"Residenza Esempio - Torino",
		);
		const bolzano = parseBolzano(bolzanoJson());
		expect(bolzano.rows.map((row) => row.nationalId)).toContain("c9t9900");
		expect(bolzano.rows.every((row) => row.latitude !== null)).toBe(true);
		const calabria = parseCalabria(calabriaCsv());
		// One facility under two types is one page.
		expect(calabria.rows.filter((row) => row.name === "Villa Esempio")).toHaveLength(1);
		expect(calabria.rows.every((row) => row.provinceAbbreviation === "CS")).toBe(true);
		expect(() => parseTrento("not,the,expected\n1,2,3\n")).toThrow(/no column/);
	});
});

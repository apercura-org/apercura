import { describe, expect, it } from "vitest";
import {
	acceptGeocode,
	buildGeocodeCsv,
	geocodeInput,
	parseGeocodeCsv,
	siteLabel,
} from "../geocode";
import {
	checkBreakers,
	checkFiles,
	checkOrphans,
	checkQuarantine,
	checkStaging,
	verdict,
} from "../guards";
import { coarseTag } from "../outbox";
import { AMELI_COLUMNS, ameliAddress, ameliRow } from "../sources/fr/ameli";
import { finessRow } from "../sources/fr/finess";
import { copyEscape, copyLine } from "./copy";
import type { SourceFile } from "./files";
import { mapColumns, parseQuotedRecord } from "./text";

describe("COPY text format", () => {
	it("escapes special characters and nulls", () => {
		expect(copyEscape(null)).toBe("\\N");
		expect(copyEscape(undefined)).toBe("\\N");
		expect(copyEscape("a\tb\nc\\d\re")).toBe("a\\tb\\nc\\\\d\\re");
		expect(copyEscape(42)).toBe("42");
		expect(copyLine(["a", null, 1])).toBe("a\t\\N\t1\n");
	});
});

describe("quoted records (Ameli)", () => {
	it("parses quotes, escaped quotes and delimiters inside quotes", () => {
		expect(parseQuotedRecord('"a";"b;c";"d ""e"""', ";")).toEqual(["a", "b;c", 'd "e"']);
		expect(parseQuotedRecord('"a";;"c"', ";")).toEqual(["a", "", "c"]);
		expect(parseQuotedRecord("x,y", ",")).toEqual(["x", "y"]);
	});

	it("signals an unterminated quoted field", () => {
		expect(parseQuotedRecord('"a";"multi', ";")).toBeNull();
	});

	it("maps Ameli rows, skipping out-of-scope specialties", () => {
		const header = Object.values(AMELI_COLUMNS);
		const index = mapColumns("ameli", header, AMELI_COLUMNS);
		const row = (overrides: Partial<Record<keyof typeof AMELI_COLUMNS, string>>) =>
			(Object.keys(AMELI_COLUMNS) as (keyof typeof AMELI_COLUMNS)[]).map(
				(key) =>
					overrides[key] ??
					{
						lastName: "EXEMPLE",
						firstName: "CAMILLE",
						carteVitale: "true",
						apcv: "false",
						specialtyCode: "01",
						postcode: "75015",
						city: "PARIS",
						optionCode: "3",
						billingSector: "3",
						phone: "01 99 00 00 42",
						street: "12 RUE EXEMPLE",
						complement: "",
						locality: "",
						company: "",
					}[key] ??
					"",
			);
		expect(ameliRow(row({}), index, 2)).toEqual([
			2,
			"EXEMPLE",
			"CAMILLE",
			"01",
			"75015",
			"PARIS",
			"true",
			"false",
			"3",
			"3",
			"+33199000042",
			"12 RUE EXEMPLE",
			"12 Rue Exemple",
			null,
		]);
		// Pharmacists (50) and opticians (64) are not imported; nurses (24) and, since #290,
		// physiotherapists (26) are.
		expect(ameliRow(row({ specialtyCode: "50" }), index, 3)).toBeNull();
		expect(ameliRow(row({ specialtyCode: "64" }), index, 3)).toBeNull();
		expect(ameliRow(row({ specialtyCode: "26" }), index, 3)?.[3]).toBe("26");
		expect(
			ameliRow(
				row({ specialtyCode: "24", optionCode: "", billingSector: "1", phone: "", street: "" }),
				index,
				3,
			),
		).toEqual([
			3,
			"EXEMPLE",
			"CAMILLE",
			"24",
			"75015",
			"PARIS",
			"true",
			"false",
			"1",
			null,
			null,
			null,
			null,
			null,
		]);
		expect(ameliRow(row({ postcode: "DAX" }), index, 4)).toBe("invalid");
		expect(
			ameliRow(row({ billingSector: "Secteur 2", optionCode: "OPTAM" }), index, 5)?.slice(8, 10),
		).toEqual([null, null]);
		// A number that is not a French one is dropped, the row kept.
		expect(ameliRow(row({ phone: "12" }), index, 6)?.[10]).toBeNull();
		// The practice address (#370), with its complement and lieu-dit.
		expect(
			ameliRow(
				row({
					street: "104 RUE DE SAINT FIACRE",
					complement: "MAISON MEDICALE",
					locality: "KERNE",
				}),
				index,
				7,
			)?.slice(12),
		).toEqual(["104 Rue de Saint Fiacre", "Maison Medicale, Kerne"]);
	});

	it("reads Ameli's practice address as people read it, never a postal box (#370)", () => {
		expect(ameliAddress("104 RUE DE SAINT FIACRE", "", "")).toEqual({
			line: "104 Rue de Saint Fiacre",
			complement: null,
		});
		// Without a street, the lieu-dit is the address, and not repeated as the complement.
		expect(ameliAddress("", "CABINET MEDICAL", "LIEU DIT KERGOFF")).toEqual({
			line: "Lieu Dit Kergoff",
			complement: "Cabinet Medical",
		});
		// A postal box is where letters go, not patients.
		expect(ameliAddress("BP 132", "", "")).toEqual({ line: null, complement: null });
		expect(ameliAddress("CS 30001", "BATIMENT A", "")).toEqual({ line: null, complement: null });
		// On-call regulation is where patients call, not where they go.
		for (const [street, complement, locality, company] of [
			["PDSA", "", "", "PDSA"],
			["200 AVENUE DU CAPITAINE DHONNE", "DDSIS - SAMU 01", "", "PDSA"],
			["RUE MARGUERITE CLERBOUT", "CH LAON", "SAMU RÉGULATION LIBÉRALE", ""],
			["QUARTIER ST CHRISTOPHE", "CH DIGNE,CENTRE 15", "", ""],
			["34 RUE DE MARLE", "", "", "CENTRE HOSPITALIER DE GUERET REGULATION"],
		]) {
			expect(ameliAddress(street, complement, locality, company)).toEqual({
				line: null,
				complement: null,
			});
		}
		// A walk-in practice is one.
		expect(
			ameliAddress("12 RUE DE LA PAIX", "PERMANENCE MEDICALE", "", "SELARL PERMANENCE"),
		).toEqual({ line: "12 Rue de la Paix", complement: "Permanence Medicale" });
		expect(ameliAddress(undefined, undefined, undefined)).toEqual({
			line: null,
			complement: null,
		});
	});
});

describe("FINESS+ establishments", () => {
	const open = {
		informationsGeneralesEGE: {
			numFinessEge: "759999001",
			nomEgeLong: "HOPITAL FICTIF   ",
			dateFermeture: null,
		},
		categorieentiteGeographiqueExercice: "355",
		adresse: [
			{
				cogCommune: "75113",
				codePostal: "75013",
				coordonneesGeographique: { directionLatitude: "48.835", directionLongitude: "2.36" },
			},
		],
		contact: [{ telecom: { telephone: "0199000100" } }],
		etatObjet: "A",
	};

	it("keeps open establishments with WGS84 coordinates", () => {
		expect(finessRow(open)).toEqual([
			"759999001",
			"Hopital Fictif",
			"hopital-fictif-759999001",
			"355",
			"75113",
			"75013",
			"48.835",
			"2.36",
			"+33199000100",
			// No street line, building or town in this fixture (#323).
			null,
			null,
			null,
		]);
	});

	it("drops closed establishments and invalid coordinates", () => {
		expect(finessRow({ ...open, etatObjet: "I" })).toBeNull();
		expect(
			finessRow({
				...open,
				informationsGeneralesEGE: { ...open.informationsGeneralesEGE, dateFermeture: "2020-01-01" },
			}),
		).toBeNull();
		const noCoords = finessRow({
			...open,
			adresse: [
				{
					...open.adresse[0],
					coordonneesGeographique: { directionLatitude: "x", directionLongitude: "999" },
				},
			],
		});
		expect(noCoords?.slice(6, 8)).toEqual([null, null]);
	});
});

describe("geocoding", () => {
	const inputs = [
		geocodeInput("24 Rue Dauphine", "75006", "75106"),
		geocodeInput('Rue "A, B"', "75015", null),
	];

	it("builds the CSV request body with quoting", () => {
		expect(buildGeocodeCsv(inputs)).toBe(
			'key,adresse,postcode,citycode\n0,24 Rue Dauphine,75006,75106\n1,"Rue ""A, B""",75015,\n',
		);
	});

	it("parses results back by row key", () => {
		const csv = [
			"key,adresse,postcode,citycode,latitude,longitude,result_score,result_type,result_citycode",
			"0,24 Rue Dauphine,75006,75106,48.854906,2.339352,0.97,housenumber,75106",
			'1,"Rue ""A, B""",75015,,,,,,',
		].join("\n");
		const results = parseGeocodeCsv(csv, inputs);
		expect(results[0]).toEqual({
			key: inputs[0]?.key,
			latitude: 48.854906,
			longitude: 2.339352,
			score: 0.97,
			resultType: "housenumber",
			resultCitycode: "75106",
			precision: "address",
			label: null,
			housenumber: null,
			name: null,
			street: null,
			postcode: null,
			city: null,
		});
		expect(results[1]?.precision).toBeNull();
	});

	it("parses the BAN label and its parts when the answer has them", () => {
		const csv = [
			"key,adresse,postcode,citycode,latitude,longitude,result_score,result_type,result_citycode,result_label,result_housenumber,result_name,result_street,result_postcode,result_city",
			"0,24 Rue Dauphine,75006,75106,48.85,2.33,0.97,housenumber,75106,24 Rue Dauphine 75006 Paris,24,24 Rue Dauphine,Rue Dauphine,75006,Paris",
		].join("\n");
		expect(parseGeocodeCsv(csv, inputs)[0]).toMatchObject({
			label: "24 Rue Dauphine 75006 Paris",
			housenumber: "24",
			name: "24 Rue Dauphine",
			street: "Rue Dauphine",
			postcode: "75006",
			city: "Paris",
		});
	});

	describe("site labels", () => {
		const result = {
			score: 0.97,
			resultCitycode: "75116",
			resultType: "housenumber",
			label: "34 Avenue du Général Sarrail 75016 Paris",
			name: "34 Avenue du Général Sarrail",
			street: "Avenue du Général Sarrail",
		};
		const site = { addressLine: "34 Avenue du General Sarrail", placeCode: "75116" };

		it("displays the BAN street of a sure match in the site's commune", () => {
			expect(siteLabel(result, site)).toEqual({
				geoLabel: "34 Avenue du Général Sarrail 75016 Paris",
				geoAddressLine: "34 Avenue du Général Sarrail",
			});
			// From 0.8 included.
			expect(siteLabel({ ...result, score: 0.8 }, site).geoAddressLine).not.toBeNull();
		});

		it("keeps the registry text below 0.8, in another commune or without a place", () => {
			const none = { geoLabel: null, geoAddressLine: null };
			expect(siteLabel({ ...result, score: 0.79 }, site)).toEqual(none);
			expect(siteLabel({ ...result, resultCitycode: "75056" }, site)).toEqual(none);
			expect(siteLabel(result, { ...site, placeCode: null })).toEqual(none);
			expect(siteLabel(result, { ...site, addressLine: null })).toEqual(none);
		});

		it("keeps the label but not the line when the BAN names another street", () => {
			expect(siteLabel({ ...result, street: "Avenue du Général Leclerc" }, site)).toEqual({
				geoLabel: result.label,
				geoAddressLine: null,
			});
		});

		it("uses the name of a locality, which has no street", () => {
			const locality = { ...result, resultType: "locality", street: null, name: "Le Bourg" };
			expect(siteLabel(locality, { addressLine: "Le Bourg", placeCode: "75116" })).toMatchObject({
				geoAddressLine: "Le Bourg",
			});
		});
	});

	it("accepts a result only above 0.6 and in an expected commune", () => {
		const result = { score: 0.7, resultCitycode: "75106", latitude: 48.8, longitude: 2.3 };
		expect(acceptGeocode(result, new Set(["75056", "75106"]))).toBe(true);
		expect(acceptGeocode({ ...result, score: 0.59 }, new Set(["75106"]))).toBe(false);
		expect(acceptGeocode(result, new Set(["75107"]))).toBe(false);
		expect(acceptGeocode(result, new Set())).toBe(false);
	});
});

const file = (overrides: Partial<SourceFile>): SourceFile => ({
	key: "personneActivite",
	url: "x",
	resolvedUrl: "x",
	path: "x",
	bytes: 1000,
	sha256: "0",
	lastModified: null,
	utf8Valid: true,
	endsWithNewline: true,
	...overrides,
});

describe("guards", () => {
	it("blocks a truncated file and invalid UTF-8, without override", () => {
		const checks = checkFiles([file({ endsWithNewline: false, utf8Valid: false })], null);
		const result = verdict(checks, true);
		expect(result.ok).toBe(false);
		expect(result.blocking.map((check) => check.name)).toEqual([
			"personneActivite.final_newline",
			"personneActivite.utf8",
		]);
		expect(result.approvable).toBe(false);
	});

	it("blocks a size change above 10% unless approved", () => {
		const checks = checkFiles([file({ bytes: 850 })], { personneActivite: { bytes: 1000 } });
		expect(verdict(checks, false)).toMatchObject({ ok: false, approvable: true });
		expect(verdict(checks, true)).toMatchObject({ ok: true });
		expect(
			verdict(checkFiles([file({ bytes: 950 })], { personneActivite: { bytes: 1000 } }), false).ok,
		).toBe(true);
	});

	it("fails above 0.1% quarantined lines", () => {
		expect(checkQuarantine({ a: { lines: 10_000, quarantined: 10 } })[0]?.ok).toBe(true);
		expect(checkQuarantine({ a: { lines: 10_000, quarantined: 11 } })[0]?.ok).toBe(false);
		expect(checkQuarantine({ a: { lines: 0, quarantined: 0 } })[0]?.ok).toBe(false);
	});

	it("checks staging volumes against the last success", () => {
		const base = {
			rows: 1000,
			rppsByProfession: { "10": 500, "40": 100 },
			rowsWithStructure: 800,
			rowsWithCommune: 790,
			invalidRpps: 0,
		};
		expect(verdict(checkStaging(base, base), false).ok).toBe(true);
		const shrunk = { ...base, rows: 960, rppsByProfession: { "10": 489, "40": 100 } };
		expect(verdict(checkStaging(shrunk, base), false).blocking.map((check) => check.name)).toEqual([
			"staging.rows",
			"staging.rpps.10",
		]);
		expect(verdict(checkStaging({ ...base, rowsWithCommune: 700 }, null), false).ok).toBe(false);
		expect(verdict(checkStaging({ ...base, invalidRpps: 1 }, null), true).ok).toBe(false);
		// A profession the last success did not stage has nothing to be compared with.
		const withNurses = { ...base, rppsByProfession: { ...base.rppsByProfession, "60": 400 } };
		expect(checkStaging(withNurses, base).map((check) => check.name)).not.toContain(
			"staging.rpps.60",
		);
	});

	it("trips the circuit breakers above 1% unpublished or 10% modified", () => {
		const pages = { previousTotal: 1000, previousIndexable: 800, updated: 50, unpublished: 8 };
		expect(verdict(checkBreakers(pages), false).ok).toBe(true);
		expect(verdict(checkBreakers({ ...pages, unpublished: 9 }), false).ok).toBe(false);
		expect(verdict(checkBreakers({ ...pages, updated: 101 }), false).ok).toBe(false);
		expect(verdict(checkBreakers({ ...pages, updated: 101 }), true).ok).toBe(true);
		expect(checkBreakers({ ...pages, previousTotal: 0 })).toEqual([]);
	});
});

describe("outbox", () => {
	it("derives coarse tags", () => {
		expect(coarseTag("practitioner:12")).toBe("practitioner:*");
		expect(coarseTag("listing:cardiologue:75")).toBe("listing:*");
		// A tag without a kind is sent as it is: `sitemap:*` would match nothing.
		expect(coarseTag("sitemap")).toBe("sitemap");
	});
});

describe("orphan guard", () => {
	it("passes when every indexable page is listed, blocks (approvable) otherwise", () => {
		expect(verdict(checkOrphans({ count: 0, examples: [] }), false).ok).toBe(true);
		const orphan = checkOrphans({ count: 2, examples: ["a-19999990013", "b-19999990021"] });
		expect(verdict(orphan, false).ok).toBe(false);
		expect(verdict(orphan, true).ok).toBe(true);
		expect(orphan[0]?.detail).toContain("a-19999990013");
	});
});

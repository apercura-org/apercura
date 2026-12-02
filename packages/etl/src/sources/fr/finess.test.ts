import { describe, expect, it } from "vitest";
import { AMELI_CDS_COLUMNS, ameliCdsRow } from "./ameli-cds";
import { finessAddressComplement, finessCity, finessRow, finessStreetLine } from "./finess";

describe("FINESS+ addresses (#323)", () => {
	it("reads the street line as people read it", () => {
		expect(finessStreetLine({ ligneQuatre: "62 AVENUE DE JASSERON" })).toBe(
			"62 Avenue de Jasseron",
		);
		expect(
			finessStreetLine({
				numeroVoie: "7",
				complementVoie: "B",
				typeVoie: "R",
				libelleVoie: "DU  MARCHE",
			}),
		).toBe("7 B R du Marche");
		expect(finessStreetLine({})).toBeNull();
		expect(finessStreetLine(undefined)).toBeNull();
	});

	it("keeps a building or a lieu-dit, never a postal box", () => {
		expect(finessAddressComplement({ lieuDit: "BP 132" })).toBeNull();
		expect(finessAddressComplement({ lieuDit: "CS 30001" })).toBeNull();
		expect(
			finessAddressComplement({ complementPointGeographique: "BATIMENT B", lieuDit: "LE BOURG" }),
		).toBe("Batiment B, le Bourg");
	});

	it("writes the town without its CEDEX", () => {
		expect(finessCity({ ligneAcheminement: "PARIS CEDEX 13" })).toBe("Paris");
		expect(finessCity({ ligneAcheminement: "BOURG EN BRESSE" })).toBe("Bourg en Bresse");
		expect(finessCity({})).toBeNull();
	});

	it("stages an open establishment with its address, and no closed one", () => {
		const open = {
			informationsGeneralesEGE: { numFinessEge: "759999101", nomEgeLong: "PHARMACIE FICTIVE " },
			categorieentiteGeographiqueExercice: "620",
			adresse: [
				{
					ligneQuatre: "12 AVENUE DES GOBELINS",
					lieuDit: "BP 5",
					ligneAcheminement: "PARIS CEDEX 13",
					cogCommune: "75113",
					codePostal: "75013",
					coordonneesGeographique: { directionLatitude: "48.8365", directionLongitude: "2.3515" },
				},
			],
			contact: [{ telecom: { telephone: "0199000101" } }],
			etatObjet: "A",
		};
		expect(finessRow(open)).toEqual([
			"759999101",
			"Pharmacie Fictive",
			"pharmacie-fictive-759999101",
			"620",
			"75113",
			"75013",
			"48.8365",
			"2.3515",
			"+33199000101",
			"12 Avenue des Gobelins",
			null,
			"Paris",
		]);
		expect(finessRow({ ...open, etatObjet: "I" })).toBeNull();
	});
});

describe("Ameli's list of health centres (#323)", () => {
	const index = Object.fromEntries(
		Object.keys(AMELI_CDS_COLUMNS).map((key, position) => [key, position]),
	) as Record<keyof typeof AMELI_CDS_COLUMNS, number>;

	it("stages a row by its FINESS number, its phone in E.164", () => {
		expect(ameliCdsRow(["759999106", "01", "124", "0199000109", "75013"], index, 2)).toEqual([
			2,
			"759999106",
			"01",
			"+33199000109",
			"75013",
			"124",
		]);
		expect(ameliCdsRow(["2a9999106", "", "124", "", "20000"], index, 3)).toEqual([
			3,
			"2A9999106",
			null,
			null,
			"20000",
			"124",
		]);
	});

	it("quarantines a row without a FINESS number or with a broken postcode", () => {
		expect(ameliCdsRow(["", "01", "124", "", "75013"], index, 4)).toBe("invalid");
		expect(ameliCdsRow(["75999910", "01", "124", "", "75013"], index, 5)).toBe("invalid");
		expect(ameliCdsRow(["759999106", "01", "124", "", "7501"], index, 6)).toBe("invalid");
	});
});

import { describe, expect, it } from "vitest";
import {
	type CoverageDepartment,
	listAreas,
	mayHaveRegionalGap,
	regionalGap,
} from "./regional-gap";

const department = (
	code: string,
	name: string,
	listed: boolean,
	region: [string, string] = ["", ""],
): CoverageDepartment => ({ code, name, regionCode: region[0], regionName: region[1], listed });

describe("regionalGap", () => {
	// Austria: the Bundesländer are the departments, without regions; doctors in three of them.
	const austria = [
		department("4", "Oberösterreich", false),
		department("5", "Salzburg", true),
		department("6", "Steiermark", true),
		department("9", "Wien", true),
	];

	it("names the departments that list the kind when the place's lists none", () => {
		expect(regionalGap(austria, "4")).toEqual({
			area: { code: "4", name: "Oberösterreich" },
			covered: [
				{ code: "5", name: "Salzburg" },
				{ code: "6", name: "Steiermark" },
				{ code: "9", name: "Wien" },
			],
		});
	});

	it("is no gap where the place's area lists the kind", () => {
		expect(regionalGap(austria, "9")).toBeNull();
	});

	// Germany: Kreise grouped by Land; pharmacies in Thüringen and Brandenburg only.
	const thueringen: [string, string] = ["16", "Thüringen"];
	const germany = [
		department("09162", "München", false, ["09", "Bayern"]),
		department("12054", "Potsdam", true, ["12", "Brandenburg"]),
		department("16051", "Erfurt", false, thueringen),
		department("16053", "Jena", true, thueringen),
	];

	it("names regions where the market groups its departments into regions", () => {
		expect(regionalGap(germany, "09162")).toEqual({
			area: { code: "09", name: "Bayern" },
			covered: [
				{ code: "12", name: "Brandenburg" },
				{ code: "16", name: "Thüringen" },
			],
		});
	});

	it("is no gap for a department without the kind in a region that lists it", () => {
		expect(regionalGap(germany, "16051")).toBeNull();
	});

	it("is no gap when the market lists the kind nowhere, or the place is unknown", () => {
		const none = germany.map((row) => ({ ...row, listed: false }));
		expect(regionalGap(none, "09162")).toBeNull();
		expect(regionalGap(germany, "99999")).toBeNull();
		expect(regionalGap(germany, null)).toBeNull();
	});

	it("is never asked in a market of one national source (#277)", () => {
		// Finland: the Service Catalogue covers every wellbeing services county.
		expect(mayHaveRegionalGap("FI")).toBe(false);
		// Markets whose lists are regional.
		for (const country of ["AT", "DE", "CH", "SE"]) expect(mayHaveRegionalGap(country)).toBe(true);
	});

	// #287: a Brandenburg pharmacy once placed in Vorpommern-Greifswald made the search claim
	// Mecklenburg-Vorpommern; the covered Länder are those of the lists, not where rows landed.
	const misplaced = [
		...germany,
		department("13075", "Vorpommern-Greifswald", true, ["13", "Mecklenburg-Vorpommern"]),
	];

	it("names the regions of the kind's lists, never one a misplaced facility lies in", () => {
		const areas = listAreas("DE", ["de-apo-bb", "de-apo-th"]);
		expect(areas).toEqual(["12", "16"]);
		expect(regionalGap(misplaced, "09162", areas)?.covered).toEqual([
			{ code: "12", name: "Brandenburg" },
			{ code: "16", name: "Thüringen" },
		]);
		// Where a facility is listed, the search lists it: no gap there either way.
		expect(regionalGap(misplaced, "13075", areas)).toBeNull();
		// Berlin's pharmacies join (#327), and the care homes and hospices have their own Länder.
		expect(listAreas("DE", ["de-apo-bb", "de-apo-th", "de-apo-be"])).toEqual(["11", "12", "16"]);
		expect(
			listAreas("DE", ["de-pfl-nw", "de-pfl-be", "de-pfl-bb", "de-pfl-hh", "de-pfl-th"]),
		).toEqual(["02", "05", "11", "12", "16"]);
		expect(listAreas("DE", ["de-hos-be", "de-hos-th"])).toEqual(["11", "16"]);
	});

	it("names the cantons of Switzerland's lists, not those their homes lie in", () => {
		const switzerland = [
			department("1101", "Bezirk Bucheggberg", true, ["SO", "Solothurn"]),
			department("241", "Jura bernois", true, ["BE", "Bern / Berne"]),
			department("2225", "District de Lausanne", false, ["VD", "Vaud"]),
		];
		const areas = listAreas("CH", ["ch-be-heime", "ch-zh-stadt-heime"]);
		expect(areas).toEqual(["BE", "ZH"]);
		expect(regionalGap(switzerland, "2225", areas)?.covered).toEqual([
			{ code: "BE", name: "Bern / Berne" },
		]);
	});

	it("reads the listing pages alone where a list is national or the market has no regional lists", () => {
		expect(listAreas("DE", ["de-apo-bb", "de-destatis-khv"])).toBeNull();
		expect(listAreas("CH", ["ch-bag-kzp", "ch-be-spitaeler"])).toBeNull();
		expect(listAreas("AT", ["at-aekooe"])).toBeNull();
		expect(listAreas("DE", [])).toBeNull();
	});
});

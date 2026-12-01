import { describe, expect, it } from "vitest";
import { type CoverageDepartment, mayHaveRegionalGap, regionalGap } from "./regional-gap";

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
});

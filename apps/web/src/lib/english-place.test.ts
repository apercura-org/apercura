import { GB_REGIONS, MT_DISTRICTS } from "@apercura/core/country";
import { describe, expect, it } from "vitest";
import { englishPlaceForms, GB_AREA_FORMS, GB_REGION_ARTICLES } from "./english-place";

const gb = (label: string, kind: string, code: string) =>
	englishPlaceForms(label, { country: "GB", kind, code });

describe("a UK region's and local authority's forms", () => {
	it.each([
		["North East", "E12000001", "in the North East", "of the North East"],
		["East of England", "E12000006", "in the East of England", "of the East of England"],
		["London", "E12000007", "in London", "of London"],
		[
			"Yorkshire and The Humber",
			"E12000003",
			"in Yorkshire and The Humber",
			"of Yorkshire and The Humber",
		],
		["Scotland", "S92000003", "in Scotland", "of Scotland"],
		["Northern Ireland", "N92000002", "in Northern Ireland", "of Northern Ireland"],
	])("%s: %s, %s", (label, code, at, of) => {
		expect(gb(label, "region", code)).toEqual({ at, of });
	});

	it.each([
		["Isle of Wight", "E06000046", "on the Isle of Wight", "of the Isle of Wight"],
		["Isles of Scilly", "E06000053", "on the Isles of Scilly", "of the Isles of Scilly"],
		["Isle of Anglesey", "W06000001", "on the Isle of Anglesey", "of the Isle of Anglesey"],
		["Vale of Glamorgan", "W06000014", "in the Vale of Glamorgan", "of the Vale of Glamorgan"],
		["City of London", "E09000001", "in the City of London", "of the City of London"],
		["Scottish Borders", "S12000026", "in the Scottish Borders", "of the Scottish Borders"],
		["Camden", "E09000007", "in Camden", "of Camden"],
		["Wirral", "E08000015", "in Wirral", "of Wirral"],
		["Highland", "S12000017", "in Highland", "of Highland"],
	])("%s: %s, %s", (label, code, at, of) => {
		expect(gb(label, "department", code)).toEqual({ at, of });
	});

	it("knows the regions and local authorities it names", () => {
		expect([...GB_REGION_ARTICLES].filter((code) => !GB_REGIONS[code])).toEqual([]);
		// ONS local authority codes: E06–E09 (England), S12 (Scotland), W06 (Wales).
		expect(
			Object.keys(GB_AREA_FORMS).filter((code) => !/^(?:E0[6-9]|S12|W06)\d{6}$/.test(code)),
		).toEqual([]);
	});
});

describe("other places' English forms", () => {
	it("gives Malta's districts the", () => {
		for (const code of Object.keys(MT_DISTRICTS)) {
			const label = `${MT_DISTRICTS[code]} District`;
			expect(englishPlaceForms(label, { country: "MT", kind: "department", code })).toEqual({
				at: `in the ${label}`,
				of: `of the ${label}`,
			});
		}
		expect(englishPlaceForms("Mosta", { country: "MT", kind: "commune", code: "01539" }).at).toBe(
			"in Mosta",
		);
	});

	it("reads Ireland's counties and France's departments bare", () => {
		expect(
			englishPlaceForms("County Cork", { country: "IE", kind: "department", code: "CK" }),
		).toEqual({ at: "in County Cork", of: "of County Cork" });
		expect(
			englishPlaceForms("Puy-de-Dôme (63)", { country: "FR", kind: "department", code: "63" }).at,
		).toBe("in Puy-de-Dôme (63)");
	});

	it.each([
		["United Kingdom", "GB", "in the United Kingdom"],
		["Netherlands", "NL", "in the Netherlands"],
		["Ireland", "IE", "in Ireland"],
		["Malta", "MT", "in Malta"],
		["Czechia", "CZ", "in Czechia"],
	])("%s: %s", (label, code, at) => {
		expect(englishPlaceForms(label, { country: code, kind: "country", code }).at).toBe(at);
	});
});

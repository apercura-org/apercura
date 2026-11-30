import { describe, expect, it } from "vitest";
import { allListingSlugs } from "./fr";
import {
	allHrListingSlugs,
	HR_ACTIVITIES,
	HR_DEFAULT_PROFESSIONS,
	HR_DENTIST,
	HR_FAMILY_DOCTOR,
	HR_GYNAECOLOGIST,
	HR_PAEDIATRICIAN,
	HR_RESERVED_SEGMENTS,
	hrListingSlugFor,
	hrProfessionOfActivity,
	hrProfessionOfListingSlug,
	isHrListingSlug,
} from "./hr";
import * as taxonomy from "./index";

describe("the Croatian taxonomy", () => {
	it("reads the kind of doctor from the list a row comes from", () => {
		expect(hrProfessionOfActivity("opca")).toBe(HR_FAMILY_DOCTOR);
		expect(hrProfessionOfActivity(" ped ")).toBe(HR_PAEDIATRICIAN);
		expect(hrProfessionOfActivity("gin")).toBe(HR_GYNAECOLOGIST);
		expect(hrProfessionOfActivity("dent")).toBe(HR_DENTIST);
		for (const code of ["", null, undefined, "skz", "toString"]) {
			expect(hrProfessionOfActivity(code)).toBeNull();
		}
		expect(Object.keys(HR_ACTIVITIES)).toEqual(["opca", "ped", "gin", "dent"]);
	});

	it("gives each kind one listing", () => {
		expect(hrListingSlugFor(HR_FAMILY_DOCTOR, "opca")).toBe("obiteljska-medicina");
		expect(hrListingSlugFor(HR_PAEDIATRICIAN, null)).toBe("pedijatrija");
		expect(hrListingSlugFor(HR_GYNAECOLOGIST)).toBe("ginekologija");
		expect(hrListingSlugFor(HR_DENTIST, "dent")).toBe("dentalna-medicina");
		expect(hrListingSlugFor("XX", null)).toBeNull();
		expect(HR_DEFAULT_PROFESSIONS).toEqual([
			HR_FAMILY_DOCTOR,
			HR_PAEDIATRICIAN,
			HR_GYNAECOLOGIST,
			HR_DENTIST,
		]);
		expect(hrProfessionOfListingSlug("dentalna-medicina")).toBe(HR_DENTIST);
		expect(hrProfessionOfListingSlug("lijecnik")).toBeUndefined();
	});

	it("never shares a listing slug with another market, nor with its own route segments", () => {
		const others = new Set<string>(allListingSlugs());
		for (const [name, value] of Object.entries(taxonomy)) {
			if (/^all[A-Z][a-z]ListingSlugs$/.test(name) && name !== "allHrListingSlugs") {
				for (const slug of (value as () => Iterable<string>)()) others.add(slug);
			}
		}
		expect(others.size).toBeGreaterThan(100);
		expect([...allHrListingSlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allHrListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isHrListingSlug(slug)).toBe(true);
		}
		for (const segment of HR_RESERVED_SEGMENTS) expect(isHrListingSlug(segment)).toBe(false);
		expect(isHrListingSlug("ginekolog")).toBe(false);
	});
});

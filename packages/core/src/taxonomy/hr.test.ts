import { describe, expect, it } from "vitest";
import { allListingSlugs } from "./fr";
import {
	allHrListingSlugs,
	allHrTaxonomySlugs,
	HR_ACTIVITIES,
	HR_DEFAULT_PROFESSIONS,
	HR_DENTIST,
	HR_FAMILY_DOCTOR,
	HR_GYNAECOLOGIST,
	HR_HEALTH_CENTRE,
	HR_HOME_NURSING,
	HR_HOME_PHYSIOTHERAPY,
	HR_HOSPITAL,
	HR_LABORATORY,
	HR_PAEDIATRICIAN,
	HR_PHARMACY,
	HR_PHARMACY_DEPOT,
	HR_POLYCLINIC,
	HR_PUBLIC_HEALTH_INSTITUTE,
	HR_RESERVED_SEGMENTS,
	HR_SPECIALIST_PRACTICE,
	hrKindSlugOf,
	hrListingSlugFor,
	hrProfessionOfActivity,
	hrProfessionOfListingSlug,
	hrSpecialistKindOfType,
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
			HR_POLYCLINIC,
			HR_SPECIALIST_PRACTICE,
			HR_HEALTH_CENTRE,
			HR_PUBLIC_HEALTH_INSTITUTE,
			HR_HOME_PHYSIOTHERAPY,
			HR_HOME_NURSING,
			HR_LABORATORY,
			HR_PHARMACY,
			HR_PHARMACY_DEPOT,
			HR_HOSPITAL,
		]);
		expect(hrListingSlugFor(HR_PHARMACY_DEPOT)).toBe("ljekarne");
		expect(hrKindSlugOf(HR_PHARMACY_DEPOT)).toBe("ljekarnicki-depo");
		expect(hrListingSlugFor(HR_HOSPITAL)).toBe("bolnice");
		expect(hrProfessionOfListingSlug("dentalna-medicina")).toBe(HR_DENTIST);
		expect(hrProfessionOfListingSlug("lijecnik")).toBeUndefined();
	});

	it("lists the outpatient specialist list's institutions together, each read as its own kind", () => {
		for (const code of [
			HR_POLYCLINIC,
			HR_SPECIALIST_PRACTICE,
			HR_HEALTH_CENTRE,
			HR_PUBLIC_HEALTH_INSTITUTE,
		]) {
			expect(hrListingSlugFor(code)).toBe("specijalisticka-zastita");
		}
		expect(hrProfessionOfListingSlug("specijalisticka-zastita")).toBe(HR_POLYCLINIC);
		expect(hrListingSlugFor(HR_HOME_PHYSIOTHERAPY)).toBe("fizikalna-terapija-u-kuci");
		expect(hrListingSlugFor(HR_HOME_NURSING)).toBe("zdravstvena-njega-u-kuci");
		expect(hrListingSlugFor(HR_LABORATORY)).toBe("laboratoriji");
		expect(hrKindSlugOf(HR_POLYCLINIC)).toBe("poliklinika");
		expect(hrKindSlugOf(HR_LABORATORY)).toBe("laboratorij");
		expect(hrKindSlugOf(HR_FAMILY_DOCTOR)).toBeNull();
		expect(hrKindSlugOf(null)).toBeNull();
		expect(hrSpecialistKindOfType(" POL ")).toBe(HR_POLYCLINIC);
		expect(hrSpecialistKindOfType("ppv")).toBe(HR_SPECIALIST_PRACTICE);
		expect(hrSpecialistKindOfType("ppz")).toBe(HR_SPECIALIST_PRACTICE);
		expect(hrSpecialistKindOfType("lab")).toBe(HR_SPECIALIST_PRACTICE);
		expect(hrSpecialistKindOfType("dz")).toBe(HR_HEALTH_CENTRE);
		expect(hrSpecialistKindOfType("zjz")).toBe(HR_PUBLIC_HEALTH_INSTITUTE);
		expect(hrSpecialistKindOfType("ftu")).toBeNull();
		expect([...allHrTaxonomySlugs()]).toEqual(
			expect.arrayContaining(["specijalisticka-zastita", "poliklinika", "laboratorij"]),
		);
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

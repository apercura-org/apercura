import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import {
	croatianListDates,
	croatianListsOfListing,
	croatianSourceDates,
	forListing,
	mixedCount,
} from "./croatian-wording";

const messages = messagesFor("hr-HR");
const listing = createTranslator({ locale: "hr-HR", messages, namespace: "Listing" });
const institutional = createTranslator({ locale: "hr-HR", messages, namespace: "Institutional" });

describe("Croatia's wording of institutions (#292)", () => {
	it("counts a listing of institutions in institutions, a listing of doctors in doctors", () => {
		expect(forListing(listing, "ljekarne")("count", { count: 1153 })).toBe("1.153 ustanove");
		expect(forListing(listing, "bolnice")("count", { count: 63 })).toBe("63 ustanove");
		expect(
			forListing(listing, "laboratoriji")("lead", { count: 2, place: "Vrgorac", listing: "" }),
		).toBe("HZZO-ovi popisi u ovoj kategoriji navode 2 ustanove s lokacijom u mjestu Vrgorac.");
		expect(forListing(listing, "obiteljska-medicina")("count", { count: 5 })).toBe("5 liječnika");
		// A key no institutions' text replaces is read as it is.
		expect(forListing(listing, "ljekarne")("practitionersIntro")).toBe(
			listing("practitionersIntro"),
		);
	});

	it("counts a place's doctors and institutions as pages, a listing's tile in its own words", () => {
		const count = mixedCount(listing, "HR");
		expect(count(201, 8531816)).toBe("201 stranica");
		expect(count(222, "ljekarne")).toBe("222 ustanove");
		expect(count(222, "dentalna-medicina")).toBe("222 liječnika");
		// Every other market keeps its count.
		expect(mixedCount(listing, "SI")(3, "ljekarne")).toBe(listing("count", { count: 3 }));
	});

	it("names each list's own date, the pharmacies' of 2023 apart from the doctors'", () => {
		const dates = {
			"hr-hzzo-opca": "2026-11-12",
			"hr-hzzo-ljekarne": "2023-09-28",
			"hr-geonames": "2026-11-20",
		};
		expect(croatianListsOfListing("ljekarne")).toEqual(["hr-hzzo-ljekarne"]);
		expect(croatianListsOfListing("specijalisticka-zastita")).toEqual(["hr-hzzo-skzz"]);
		expect(croatianListDates(["hr-hzzo-ljekarne", "hr-hzzo-opca", "hr-geonames"], dates)).toEqual([
			{ date: "2023-09-28", lists: ["hr-hzzo-ljekarne"] },
			{ date: "2026-11-12", lists: ["hr-hzzo-opca"] },
		]);
		expect(croatianSourceDates(institutional, "hr-HR", ["hr-hzzo-ljekarne"], dates)).toBe(
			"Popis ugovorenih ljekarni u RH: stanje 28. rujna 2023.",
		);
		expect(croatianSourceDates(institutional, "hr-HR", ["hr-hzzo-lab"], dates)).toBeNull();
	});
});

import { CY_DUTY_TIME_ZONE } from "@apercura/core/duty";
import { describe, expect, it } from "vitest";
import type { DutyEntry } from "~/server/queries/duty";
import type { PlaceRef } from "~/server/queries/types";
import {
	dutyAddressLine,
	dutyAreas,
	dutyContact,
	dutyHours,
	dutyOpeningHours,
	dutyPharmacies,
} from "./duty-view";
import { dutyListNode, ids } from "./structured-data";

/*
 * Synthetic slots of a synthetic rota, in Cyprus's time zone (UTC+2 in December, UTC+3 in
 * summer): no real pharmacy.
 */
const NICOSIA_DISTRICT: PlaceRef = {
	id: 1,
	kind: "department",
	code: "1",
	name: "Επαρχία Λευκωσίας",
	slug: "eparchia-lefkosias",
	departmentCode: "1",
};
const LARNACA_DISTRICT: PlaceRef = {
	id: 2,
	kind: "department",
	code: "4",
	name: "Επαρχία Λάρνακας",
	slug: "eparchia-larnakas",
	departmentCode: "4",
};
const commune = (id: number, name: string, slug: string, department: PlaceRef): PlaceRef => ({
	id,
	kind: "commune",
	code: String(id),
	name,
	slug,
	departmentCode: department.code,
});
const STROVOLOS = commune(11, "Στρόβολος", "strovolos", NICOSIA_DISTRICT);
const LEFKOSIA = commune(12, "Λευκωσία", "lefkosia", NICOSIA_DISTRICT);
const LARNAKA = commune(21, "Λάρνακα", "larnaka", LARNACA_DISTRICT);

const departmentOf = (place: PlaceRef) =>
	place.departmentCode === NICOSIA_DISTRICT.code ? NICOSIA_DISTRICT : LARNACA_DISTRICT;

let nextId = 1;
const entry = (
	place: PlaceRef,
	starts: string,
	ends: string,
	overrides: Partial<DutyEntry> = {},
): DutyEntry => ({
	id: nextId++,
	startsAt: Date.parse(starts),
	endsAt: Date.parse(ends),
	kind: "night",
	source: "cy-diimereyonta",
	sourceKey: String(100 + nextId),
	name: `Φαρμακείο, Οδός Παραδείγματος ${nextId}, ${place.name}`,
	address: `Οδός Παραδείγματος ${nextId}, ${place.name}`,
	addressFromRota: true,
	phone: "+35722000101",
	place,
	department: departmentOf(place),
	page: null,
	...overrides,
});

describe("dutyContact", () => {
	// A pharmacy that moved: the rota has its new address, its page the one it left.
	const rota = { address: "Οδός Νέα 11, Λάρνακα", phone: "+35724000111" };
	const page = { address: "Οδός Παλαιά 24", phone: "+35724000999" };

	it("gives the rota's address and number over the page's when they disagree", () => {
		expect(dutyContact(rota, page)).toEqual({
			address: "Οδός Νέα 11, Λάρνακα",
			addressFromRota: true,
			phone: "+35724000111",
		});
	});

	it("falls back to the page's for what the rota does not give", () => {
		// Florence's rota has no number: the page's.
		expect(dutyContact({ address: "Via della Prova 17R, Firenze", phone: null }, page)).toEqual({
			address: "Via della Prova 17R, Firenze",
			addressFromRota: true,
			phone: "+35724000999",
		});
		expect(dutyContact({ address: null, phone: "" }, page)).toEqual({
			address: "Οδός Παλαιά 24",
			addressFromRota: false,
			phone: "+35724000999",
		});
	});

	it("gives the rota's alone without a page, and nothing it lacks", () => {
		expect(dutyContact(rota, null)).toEqual({ ...rota, addressFromRota: true });
		expect(dutyContact({ address: null, phone: null }, null)).toEqual({
			address: null,
			addressFromRota: false,
			phone: null,
		});
	});
});

describe("dutyAddressLine", () => {
	it("prints the rota's address as it writes it: it ends with its own town", () => {
		expect(
			dutyAddressLine({ address: "Οδός Νέα 11, Λάρνακα", addressFromRota: true }, "Λάρνακα"),
		).toBe("Οδός Νέα 11, Λάρνακα");
		expect(
			dutyAddressLine(
				{ address: "Paseo Prueba Supuesto 4, Madrid", addressFromRota: true },
				"Madrid",
			),
		).toBe("Paseo Prueba Supuesto 4, Madrid");
		expect(
			dutyAddressLine({ address: "Via Inventata 99R, Firenze", addressFromRota: true }, "Firenze"),
		).toBe("Via Inventata 99R, Firenze");
		// The rota's town under a name other than the place's: never both.
		expect(
			dutyAddressLine(
				{ address: "Calle Ejemplo, Nº 7, 12001 Castellón", addressFromRota: true },
				"Castelló de la Plana",
			),
		).toBe("Calle Ejemplo, Nº 7, 12001 Castellón");
		expect(
			dutyAddressLine({ address: "Calle Prueba 3, Mutilva", addressFromRota: true }, "Aranguren"),
		).toBe("Calle Prueba 3, Mutilva");
	});

	it("prints a page's street with the place's name, or that name alone", () => {
		expect(dutyAddressLine({ address: "Οδός Παλαιά 24", addressFromRota: false }, "Λάρνακα")).toBe(
			"Οδός Παλαιά 24, Λάρνακα",
		);
		expect(dutyAddressLine({ address: null, addressFromRota: false }, "Λάρνακα")).toBe("Λάρνακα");
	});
});

describe("dutyHours", () => {
	it("prints a duty's hours in the market's time zone", () => {
		// 13:30–22:00 in Nicosia on Monday 14 December 2026 (UTC+2).
		expect(
			dutyHours(
				entry(STROVOLOS, "2026-12-14T11:30:00Z", "2026-12-14T20:00:00Z"),
				CY_DUTY_TIME_ZONE,
			),
		).toEqual({ day: "2026-12-14", opens: "13:30", closes: "22:00", overnight: false });
	});

	it("says when a duty closes the next day, and keeps a duty to midnight on its own day", () => {
		expect(
			dutyHours(
				entry(STROVOLOS, "2026-12-14T18:00:00Z", "2026-12-15T06:00:00Z"),
				CY_DUTY_TIME_ZONE,
			),
		).toEqual({ day: "2026-12-14", opens: "20:00", closes: "08:00", overnight: true });
		expect(
			dutyHours(entry(STROVOLOS, "2026-12-14T11:30:00Z", "2026-12-14T22:00:00Z"), CY_DUTY_TIME_ZONE)
				.overnight,
		).toBe(false);
	});

	it("reads summer time from the date, never a fixed offset", () => {
		// 13:30–23:00 in July (UTC+3).
		expect(
			dutyHours(entry(LARNAKA, "2026-07-14T10:30:00Z", "2026-07-14T20:00:00Z"), CY_DUTY_TIME_ZONE),
		).toMatchObject({ opens: "13:30", closes: "23:00" });
	});
});

describe("dutyOpeningHours", () => {
	it("is the weekday and hours of the duty, valid on its date only", () => {
		expect(
			dutyOpeningHours(
				entry(STROVOLOS, "2026-12-14T18:00:00Z", "2026-12-15T06:00:00Z"),
				CY_DUTY_TIME_ZONE,
			),
		).toEqual({
			days: ["Monday"],
			opens: "20:00",
			closes: "08:00",
			validFrom: "2026-12-14",
			validThrough: "2026-12-14",
		});
	});
});

describe("dutyAreas", () => {
	const now = Date.parse("2026-12-14T16:00:00Z"); // 18:00 in Nicosia.
	const entries = [
		entry(STROVOLOS, "2026-12-14T11:30:00Z", "2026-12-14T20:00:00Z"),
		entry(LEFKOSIA, "2026-12-15T11:30:00Z", "2026-12-15T20:00:00Z"),
		entry(LARNAKA, "2026-12-01T11:30:00Z", "2026-12-01T20:00:00Z"),
	];

	it("says where each department stands: a duty now, the next one, none", () => {
		expect(
			dutyAreas(entries, "department", now, CY_DUTY_TIME_ZONE, "el").map((area) => [
				area.place.slug,
				area.status,
			]),
		).toEqual([
			["eparchia-larnakas", "other"],
			["eparchia-lefkosias", "now"],
		]);
	});

	it("lists the communes of a department with their department, by name", () => {
		const areas = dutyAreas(entries.slice(0, 2), "place", now, CY_DUTY_TIME_ZONE, "el");
		expect(areas.map((area) => [area.place.slug, area.department.slug, area.status])).toEqual([
			["lefkosia", "eparchia-lefkosias", "next"],
			["strovolos", "eparchia-lefkosias", "now"],
		]);
		expect(areas[0]).toMatchObject({ startsAt: Date.parse("2026-12-15T11:30:00Z") });
	});
});

describe("the structured data of a page of on-duty pharmacies", () => {
	const url = "https://example.test/cy/diimerevonta-farmakeia/eparchia-lefkosias";
	const withPage = entry(STROVOLOS, "2026-12-14T11:30:00Z", "2026-12-14T20:00:00Z", {
		sourceKey: "101",
		page: {
			slug: "farmakeio-101",
			titleCode: null,
			civilityCode: null,
			firstName: "",
			lastName: "Φαρμακείο, Οδός Παραδείγματος 12, Λευκωσία",
		},
	});
	const again = {
		...withPage,
		id: 999,
		startsAt: withPage.startsAt + 86_400_000 * 3,
		endsAt: withPage.endsAt + 86_400_000 * 3,
	};
	const without = entry(LEFKOSIA, "2026-12-15T11:30:00Z", "2026-12-15T20:00:00Z", {
		sourceKey: "102",
		phone: null,
	});
	const pharmacies = dutyPharmacies([withPage, without, again], {
		url,
		country: "CY",
		timeZone: CY_DUTY_TIME_ZONE,
		pageUrl: (slug) => `https://example.test/cy/farmakeio/${slug}`,
		pageId: (pageUrl) => `${pageUrl}#establishment`,
		fragmentId: ids.dutyPharmacy,
	});

	it("is one pharmacy per rota key, with each of its duties", () => {
		expect(pharmacies).toHaveLength(2);
		expect(pharmacies[0]).toMatchObject({
			id: "https://example.test/cy/farmakeio/farmakeio-101#establishment",
			url: "https://example.test/cy/farmakeio/farmakeio-101",
			placeName: "Στρόβολος",
			country: "CY",
		});
		expect(pharmacies[0]?.hours.map((hours) => hours.validFrom)).toEqual([
			"2026-12-14",
			"2026-12-17",
		]);
		// No page: a fragment of the page of on-duty pharmacies, never a guessed URL.
		expect(pharmacies[1]).toMatchObject({
			id: `${url}#pharmacy-cy-diimereyonta-102`,
			url: null,
			phone: null,
		});
	});

	it("is an ItemList of Pharmacy nodes with dated opening hours", () => {
		const node = dutyListNode({
			url,
			name: "Διημερεύοντα φαρμακεία",
			pharmacies,
		}) as unknown as Record<string, unknown>;
		expect(node["@type"]).toBe("ItemList");
		expect(node["@id"]).toBe(`${url}#list`);
		expect(node.numberOfItems).toBe(2);
		const [first, second] = node.itemListElement as Record<string, Record<string, unknown>>[];
		expect(first?.position).toBe(1);
		expect(first?.item).toMatchObject({
			"@type": "Pharmacy",
			name: withPage.name,
			telephone: "+35722000101",
			address: { "@type": "PostalAddress", addressLocality: "Στρόβολος", addressCountry: "CY" },
			openingHoursSpecification: [
				{
					"@type": "OpeningHoursSpecification",
					dayOfWeek: ["https://schema.org/Monday"],
					opens: "13:30",
					closes: "22:00",
					validFrom: "2026-12-14",
					validThrough: "2026-12-14",
				},
				expect.objectContaining({ validFrom: "2026-12-17" }),
			],
		});
		// A pharmacy without a phone or a page has neither key.
		expect(second?.item).not.toHaveProperty("telephone");
		expect(second?.item).not.toHaveProperty("url");
	});
});

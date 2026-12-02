import { describe, expect, it } from "vitest";
import type { SitePayload } from "~/server/queries/types";
import {
	actionPlan,
	addressLines,
	formatPhone,
	localityOf,
	OWN_TOWN_MARKETS,
	ownTown,
	placeStep,
	type SiteView,
} from "./practitioner-view";
import { postalAddress } from "./structured-data";

let nextId = 1;

/** A place as the practitioner page shows it, with only what the next step reads. */
function place(
	practiceKind: string,
	options: { name?: string; phone?: string; establishment?: string } = {},
): SiteView {
	const id = nextId++;
	return {
		activityId: id,
		practiceKind,
		modeCode: null,
		roleCode: null,
		isPrimary: id === 1,
		site: { id } as SitePayload,
		name: options.name ?? `Place ${id}`,
		addressLines: [],
		coordinates: null,
		phone: options.phone
			? { e164: options.phone, display: options.phone, switchboard: false }
			: null,
		establishment: options.establishment
			? { name: options.establishment, slug: options.establishment.toLowerCase() }
			: null,
	};
}

describe("formatPhone", () => {
	it("prints a French number stored with the trunk 0 after its code (#209)", () => {
		expect(formatPhone("+330472000000")).toBe("04 72 00 00 00");
		expect(formatPhone("+33472000000")).toBe("04 72 00 00 00");
	});

	it("leaves the other plans' numbers to their own format", () => {
		expect(formatPhone("+390612345678")).not.toContain("+33");
		// Iceland: seven digits, three then four (#294).
		expect(formatPhone("+3545343080")).toBe("534 3080");
		// Slovakia's area code apart, never Czechia's plan (+420).
		expect(formatPhone("+421484155190")).toBe("048 415 51 90");
		expect(formatPhone("+421277270107")).toBe("02 7727 0107");
	});
});

describe("placeStep", () => {
	it("reads one place the way a search or listing result does", () => {
		const step = (practiceKind: string | null, hasPhone: boolean, hasEstablishment: boolean) =>
			placeStep({ practiceKind, hasPhone, hasEstablishment });
		expect(step("locum", true, true)).toBe("locum");
		expect(step("hospital", true, true)).toBe("establishment");
		expect(step("hospital", true, false)).toBe("call");
		expect(step("office", true, true)).toBe("call");
		expect(step("health_center", false, false)).toBe("no_phone");
		expect(step(null, true, false)).toBe("page");
	});
});

describe("actionPlan", () => {
	it("has no step without a place", () => {
		expect(actionPlan([])).toBeNull();
	});

	it("calls the first place when it publishes a number, without naming it", () => {
		const first = place("office", { phone: "+33100000001" });
		const plan = actionPlan([first, place("office", { phone: "+33100000002" })]);
		expect(plan).toMatchObject({ kind: "call", site: first, fallback: false });
		expect(plan?.kind === "call" && plan.phone.e164).toBe("+33100000001");
	});

	it("calls a later place when the first publishes no number, and says it is another place", () => {
		const second = place("health_center", { name: "CDS Ledru Rollin", phone: "+33600000000" });
		const plan = actionPlan([place("office"), second]);
		expect(plan).toMatchObject({ kind: "call", site: second, fallback: true });
		expect(plan?.kind === "call" && plan.phone.e164).toBe("+33600000000");
	});

	it("goes through the establishment of a later hospital place", () => {
		const hospital = place("hospital", { phone: "+33100000003", establishment: "CHU" });
		const plan = actionPlan([place("office"), place("health_center"), hospital]);
		expect(plan).toMatchObject({ kind: "establishment", site: hospital, fallback: true });
		expect(plan?.kind === "establishment" && plan.establishment.slug).toBe("chu");
	});

	it("keeps the first place's establishment ahead of a later number", () => {
		const hospital = place("hospital", { establishment: "CHU" });
		const plan = actionPlan([hospital, place("office", { phone: "+33100000004" })]);
		expect(plan).toMatchObject({ kind: "establishment", site: hospital, fallback: false });
	});

	it("says no number is published for the first place when no place can act", () => {
		const first = place("office");
		expect(actionPlan([first, place("hospital")])).toEqual({ kind: "no_phone", site: first });
	});

	it("calls a later place rather than stopping at a locum first place", () => {
		const second = place("office", { phone: "+33100000005" });
		expect(actionPlan([place("locum"), second])).toMatchObject({
			kind: "call",
			site: second,
			fallback: true,
		});
	});

	it("is a locum when no place can act and one is a locum activity", () => {
		const locum = place("locum", { phone: "+33100000006" });
		expect(actionPlan([locum])).toEqual({ kind: "locum", site: locum });
		const later = place("locum");
		expect(actionPlan([place("office"), later])).toEqual({ kind: "locum", site: later });
	});
});

describe("the town an address writes (#278)", () => {
	/** A site whose own town (`locality`) is not the municipality it is listed in. */
	const site = (postcode: string, placeName: string, locality: string | null) => ({
		addressLine: "Eksempelveien 1",
		addressComplement: null,
		postcode,
		placeName,
		locality,
	});
	/** The JSON-LD address the page writes for a site, as the practitioner page builds it. */
	const jsonLdLocality = (value: ReturnType<typeof site>, country: string) =>
		postalAddress({
			...value,
			placeName: ownTown(value, country) ?? localityOf(value.placeName, country),
			country,
		}).addressLocality;

	const CASES: [string, ReturnType<typeof site>, string, string][] = [
		["NO", site("9901", "Sør-Varanger", "Kirkenes"), "9901 Kirkenes", "Kirkenes"],
		["NO", site("2050", "Ullensaker", "Jessheim"), "2050 Jessheim", "Jessheim"],
		["SE", site("621 45", "Gotland", "Visby"), "621 45 Visby", "Visby"],
		["SE", site("980 10", "Kiruna", "Vittangi"), "980 10 Vittangi", "Vittangi"],
		["FI", site("99800", "Inari", "Ivalo"), "99800 Ivalo", "Ivalo"],
		["NL", site("8601 ZK", "Súdwest-Fryslân", "Sneek"), "8601 ZK Sneek", "Sneek"],
		["SI", site("3211", "Celje", "Škofja vas"), "3211 Škofja vas", "Škofja vas"],
	];
	for (const [country, value, line, locality] of CASES) {
		it(`prints ${locality}, not ${value.placeName} (${country}), on the page and in JSON-LD`, () => {
			expect(addressLines(value, country)).toEqual(["Eksempelveien 1", line]);
			expect(jsonLdLocality(value, country)).toBe(locality);
		});
	}

	it("falls back to the municipality when the page carries no town", () => {
		expect(addressLines(site("9901", "Sør-Varanger", null), "NO")).toEqual([
			"Eksempelveien 1",
			"9901 Sør-Varanger",
		]);
		expect(addressLines(site("621 45", "Gotland", " "), "SE")).toEqual([
			"Eksempelveien 1",
			"621 45 Gotland",
		]);
	});

	it("keeps France, and every market not listed, on its place's name", () => {
		expect(OWN_TOWN_MARKETS.has("FR")).toBe(false);
		const french = site("75010", "Paris 10e Arrondissement", "Ailleurs");
		expect(addressLines(french, "FR")).toEqual([
			"Eksempelveien 1",
			"75010 Paris 10e Arrondissement",
		]);
		expect(jsonLdLocality(french, "FR")).toBe("Paris 10e Arrondissement");
		const vienna = site("1090", "Wien-Alsergrund", "Ailleurs");
		expect(addressLines(vienna, "AT")).toEqual(["Eksempelveien 1", "1090 Wien"]);
		expect(jsonLdLocality(vienna, "AT")).toBe("Wien");
	});
});

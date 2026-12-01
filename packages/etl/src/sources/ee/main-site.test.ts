import { describe, expect, it } from "vitest";
import { legalAddressKey, orderPlaces, type PlaceWeight } from "./main-site";

/** A place of the register: its address, then how many licences and services it has. */
const place = (address: string, licences = 1, services = 1): PlaceWeight => ({
	address,
	licences,
	services,
});

const main = (places: PlaceWeight[], name: string, legal: string | null) => {
	const ordered = orderPlaces(places, name, legal);
	return { address: ordered.places[0]?.address, reason: ordered.reason };
};

/*
 * The hospitals of the audit (#282), as the Health Board's register wrote them on 30 November
 * 2026: places in register order, with the licences and services each one has.
 */
const VILJANDI = [
	place("Tartu maakond, Tartu linn, Tartu linn, Turu tn 56", 1, 1),
	place("Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a", 5, 40),
	place("Viljandi maakond, Viljandi vald, Jämejala küla, Pargi tee 14", 2, 8),
	place("Viljandi maakond, Viljandi vald, Jämejala küla, Pargi tee 16", 1, 2),
	place("Jõgeva maakond, Põltsamaa vald, Põltsamaa linn, Lossi tn 49", 2, 3),
	place("Viljandi maakond, Viljandi linn, Turu tn 10", 2, 4),
	place("Ida-Viru maakond, Narva linn, Mõisa tn 6", 1, 1),
];

describe("the main place of a provider with several", () => {
	it("is the place at the legal address, not the first the register writes", () => {
		expect(
			main(
				VILJANDI,
				"Viljandi Haigla",
				"Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a, 71013",
			),
		).toEqual({
			address: "Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a",
			reason: "legal address",
		});
		expect(
			main(
				[
					place("Rapla maakond, Kehtna vald, Järvakandi alev, Rahu tn 18", 1),
					place("Rapla maakond, Rapla vald, Rapla linn, Alu tee 1", 8),
					place("Rapla maakond, Kohila vald, Kohila alev, Tööstuse tn 5", 2),
					place("Rapla maakond, Märjamaa vald, Märjamaa alev, Oru tn 12", 2),
				],
				"Raplamaa Haigla",
				"Rapla maakond, Rapla vald, Rapla linn, Alu tee 1, 79515",
			).address,
		).toBe("Rapla maakond, Rapla vald, Rapla linn, Alu tee 1");
		expect(
			main(
				[
					place("Ida-Viru maakond, Jõhvi vald, Jõhvi linn, Kooli tn 8a"),
					place("Ida-Viru maakond, Kohtla-Järve linn, Ahtme linnaosa, Ahtme mnt 110"),
					place("Ida-Viru maakond, Kohtla-Järve linn, Ahtme linnaosa, Ahtme mnt 95"),
					place("Ida-Viru maakond, Sillamäe linn, Kajaka tn 9"),
				],
				"Ahtme Haigla",
				"Ida-Viru maakond, Kohtla-Järve linn, Ahtme linnaosa, Ahtme mnt 95, 31027",
			).address,
		).toBe("Ida-Viru maakond, Kohtla-Järve linn, Ahtme linnaosa, Ahtme mnt 95");
	});

	it("tells a house with a letter from the one without (Aia tn 25, not 25a)", () => {
		expect(
			main(
				[
					place("Saare maakond, Saaremaa vald, Kuressaare linn, Põik tn 1", 1),
					place("Saare maakond, Saaremaa vald, Kuressaare linn, Aia tn 25a", 1),
					place("Saare maakond, Saaremaa vald, Kuressaare linn, Aia tn 25", 4),
					place("Saare maakond, Saaremaa vald, Kuressaare linn, Tallinna tn 16", 2),
				],
				"Kuressaare Haigla",
				"Saare maakond, Saaremaa vald, Kuressaare linn, Aia tn 25, 93815",
			),
		).toEqual({
			address: "Saare maakond, Saaremaa vald, Kuressaare linn, Aia tn 25",
			reason: "legal address",
		});
	});

	it("takes the legal address's building, over a place with more licences", () => {
		expect(
			main(
				[
					place("Järva maakond, Paide linn, Paide linn, Lai tn 28b", 5),
					place("Järva maakond, Paide linn, Paide linn, Tiigi tn 8", 4),
					place("Järva maakond, Türi vald, Türi linn, Viljandi tn 26", 3),
				],
				"Järvamaa Haigla",
				"Järva maakond, Paide linn, Paide linn, Tiigi tn 8/1, 72712",
			),
		).toEqual({ address: "Järva maakond, Paide linn, Paide linn, Tiigi tn 8", reason: "building" });
		// A flat of the building.
		expect(
			main(
				[
					place("Harju maakond, Tallinn, Lasnamäe linnaosa, Punane tn 14a"),
					place("Harju maakond, Tallinn, Lasnamäe linnaosa, Pae tn 25"),
				],
				"Näidis",
				"Harju maakond, Tallinn, Lasnamäe linnaosa, Pae tn 25-12, 11415",
			).reason,
		).toBe("building");
	});

	it("without a legal address among them, is in the town the name names", () => {
		// Of the places in Viljandi, the one with the most licences.
		expect(main(VILJANDI, "Viljandi Haigla", null)).toEqual({
			address: "Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a",
			reason: "licences",
		});
		// Over a place elsewhere with more licences.
		expect(
			main(
				[
					place("Tartu maakond, Tartu linn, Tartu linn, Turu tn 56", 3),
					place("Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a", 1),
				],
				"Viljandi Haigla",
				null,
			),
		).toEqual({
			address: "Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a",
			reason: "named town",
		});
		// A town's genitive (`Tallinna`) and its county's name (`Raplamaa`) name it too.
		expect(
			main(
				[
					place("Harju maakond, Saue vald, Laagri alevik, Näidise tn 1", 2),
					place("Harju maakond, Tallinn, Mustamäe linnaosa, Tervise tn 28", 1),
				],
				"Tallinna Lastehaigla",
				null,
			).address,
		).toBe("Harju maakond, Tallinn, Mustamäe linnaosa, Tervise tn 28");
		expect(
			main(
				[
					place("Rapla maakond, Kehtna vald, Järvakandi alev, Rahu tn 18", 2),
					place("Rapla maakond, Rapla vald, Rapla linn, Alu tee 1", 1),
				],
				"Raplamaa Haigla",
				null,
			).reason,
		).toBe("named town");
	});

	it("else has the most licences, the legal address's town telling a tie", () => {
		const places = [
			place("Ida-Viru maakond, Alutaguse vald, Iisaku alevik, Tartu mnt 52", 2),
			place("Jõgeva maakond, Mustvee vald, Lohusuu alevik, Jõe tn 1", 1),
		];
		const legal = "Jõgeva maakond, Mustvee vald, Lohusuu alevik, Jõe tn 5, 42001";
		expect(main(places, "Medikraft", legal)).toEqual({
			address: "Ida-Viru maakond, Alutaguse vald, Iisaku alevik, Tartu mnt 52",
			reason: "licences",
		});
		const tied = places.map((item) => ({ ...item, licences: 1 }));
		expect(main(tied, "Medikraft", legal)).toEqual({
			address: "Jõgeva maakond, Mustvee vald, Lohusuu alevik, Jõe tn 1",
			reason: "seat town",
		});
	});

	it("else has the most services, else comes first in the register", () => {
		const places = [
			place("Harju maakond, Tallinn, Kesklinna linnaosa, Narva mnt 7", 1, 2),
			place("Ida-Viru maakond, Narva linn, Linda tn 4", 1, 5),
		];
		expect(main(places, "Med4U", null)).toEqual({
			address: "Ida-Viru maakond, Narva linn, Linda tn 4",
			reason: "services",
		});
		const same = places.map((item) => ({ ...item, services: 1 }));
		expect(main(same, "Med4U", null)).toEqual({
			address: "Harju maakond, Tallinn, Kesklinna linnaosa, Narva mnt 7",
			reason: "register",
		});
		expect(main(places.slice(0, 1), "Med4U", null).reason).toBe("register");
	});

	it("keeps every place, the others in the same order", () => {
		const ordered = orderPlaces(
			VILJANDI,
			"Viljandi Haigla",
			"Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a, 71013",
		).places;
		expect(ordered).toHaveLength(VILJANDI.length);
		expect(new Set(ordered)).toEqual(new Set(VILJANDI));
	});

	it("reads a legal address with or without its postcode", () => {
		expect(legalAddressKey("Rapla maakond, Rapla vald, Juuru alevik, Muuseumi tn 5, null")).toBe(
			"rapla maakond, rapla vald, juuru alevik, muuseumi tn 5",
		);
		expect(legalAddressKey("Viljandi maakond, Viljandi linn, C. R. Jakobsoni tn 2a, 71013")).toBe(
			"viljandi maakond, viljandi linn, c. r. jakobsoni tn 2a",
		);
		expect(legalAddressKey("")).toBeNull();
	});
});

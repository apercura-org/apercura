import { describe, expect, it } from "vitest";
import {
	allChannels,
	allSources,
	DUTY_CHANNELS_CHECKED,
	type DutyMarketInfo,
	dutyGuide,
	dutyInfoChecked,
	EMERGENCY_LABELS,
} from "./channels";
import {
	DUTY_INFO,
	dutyInfoOf,
	dutyPharmacyListingOf,
	dutyPlaceLevel,
	hasDutyPlacePages,
	isDutyListing,
} from "./info";

const MARKETS = Object.entries(DUTY_INFO) as [string, DutyMarketInfo][];

describe("the registry of official duty channels", () => {
	it("has an entry for each of the 25 markets, under its own code", () => {
		expect(MARKETS).toHaveLength(25);
		for (const [country, info] of MARKETS) expect(info.country, country).toBe(country);
	});

	it("cites an official page and the day it was checked for every fact", () => {
		for (const [country, info] of MARKETS) {
			expect(info.systemSources.length, country).toBeGreaterThan(0);
			expect(info.emergency.length, country).toBeGreaterThan(0);
			for (const source of allSources(info)) {
				expect(source.url, country).toMatch(/^https?:\/\/[^/\s]+\.[a-z]{2,}/);
				expect(source.publisher.trim(), `${country} ${source.url}`).not.toBe("");
				expect(source.checked, `${country} ${source.url}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
				expect(source.checked <= DUTY_CHANNELS_CHECKED, source.url).toBe(true);
			}
			for (const channel of allChannels(info)) {
				expect(channel.sources.length, channel.id).toBeGreaterThan(0);
			}
		}
	});

	it("never points to a private paid directory", () => {
		const links = MARKETS.flatMap(([, info]) => [
			...allSources(info).map((source) => source.url),
			...allChannels(info).flatMap((channel) => [
				channel.url ?? "",
				...Object.values(channel.urlByLanguage ?? {}),
			]),
		]);
		expect(links.filter((url) => /pharmacie-de-garde\.net/i.test(url))).toEqual([]);
	});

	it("gives each channel one id: a shared one is the same channel", () => {
		const byId = new Map<string, unknown>();
		for (const [country, info] of MARKETS) {
			for (const channel of allChannels(info)) {
				expect(channel.id.startsWith(`${country.toLowerCase()}-`), channel.id).toBe(true);
				const seen = byId.get(channel.id);
				if (seen) expect(channel, channel.id).toEqual(seen);
				byId.set(channel.id, channel);
			}
		}
	});

	it("dials numbers as digits, a national one with its country code", () => {
		for (const [, info] of MARKETS) {
			for (const channel of allChannels(info)) {
				if (channel.dial) expect(channel.dial, channel.id).toMatch(/^\+?\d{3,15}$/);
				if (channel.dial) expect(channel.number, channel.id).toBeTruthy();
			}
			for (const entry of [...info.emergency, ...info.areas.flatMap((a) => a.emergency ?? [])]) {
				expect(EMERGENCY_LABELS, entry.number).toContain(entry.label);
				if (entry.dial) expect(entry.dial, entry.number).toMatch(/^\+?\d{2,15}$/);
			}
		}
	});

	it("never offers a line known to be closed", () => {
		// Poland's Teleplatforma Pierwszego Kontaktu closed on 15 December 2023:
		// https://www.gov.pl/web/rpp/wazne-od-15-grudnia-2023-r-nie-funkcjonuje-juz-teleplatforma-pierwszego-kontaktu
		const closed = ["+48800137200"];
		for (const [country, info] of MARKETS) {
			const dials = [
				...allChannels(info).map((channel) => channel.dial),
				...[...info.emergency, ...info.areas.flatMap((a) => a.emergency ?? [])].map(
					(entry) => entry.dial,
				),
			];
			for (const dial of closed) expect(dials, country).not.toContain(dial);
		}
	});

	it("only replaces or confirms channels its market has", () => {
		for (const [country, info] of MARKETS) {
			const ids = new Set(info.channels.map((channel) => channel.id));
			for (const area of info.areas) {
				for (const id of [...(area.replaces ?? []), ...(area.confirms ?? [])]) {
					expect(ids.has(id), `${country} ${area.id} ${id}`).toBe(true);
				}
			}
		}
	});

	it("dates a market's facts by its latest check", () => {
		expect(dutyInfoChecked(DUTY_INFO.FR)).toBe(DUTY_CHANNELS_CHECKED);
	});
});

describe("the channels of a place", () => {
	const fr = DUTY_INFO.FR;
	const ids = (scope: Parameters<typeof dutyGuide>[1]) =>
		dutyGuide(fr, scope).channels.map((channel) => [channel.id, channel.unconfirmed]);

	it("leaves 3237's coverage to check where no official page confirms it", () => {
		expect(ids({ departmentCode: "13", regionCode: "93" })).toEqual([
			["fr-mairie", false],
			["fr-3237", true],
		]);
		expect(dutyGuide(fr, { departmentCode: "13", regionCode: "93" }).hasAreaEntry).toBe(false);
	});

	it("confirms 3237 where the regional health agency does (the Rhône)", () => {
		expect(ids({ departmentCode: "69", regionCode: "84" })).toEqual([
			["fr-mairie", false],
			["fr-3237", false],
		]);
		expect(dutyGuide(fr, { departmentCode: "69", regionCode: "84" }).hasAreaEntry).toBe(true);
	});

	it("puts an area's own channel first and drops the one it replaces (Île-de-France)", () => {
		const paris = dutyGuide(fr, { departmentCode: "75", regionCode: "11" });
		expect(paris.channels.map((channel) => channel.id)).toEqual(["fr-monpharmacien", "fr-mairie"]);
		expect(paris.notes.map((note) => note.key)).toEqual(["fees", "parisNight"]);
	});

	it("prints the market's own channels on its hub", () => {
		expect(ids(null)).toEqual([
			["fr-mairie", false],
			["fr-3237", true],
		]);
	});

	it("gives Germany's Länder their chamber's search, by the Kreis code's prefix", () => {
		const brieselang = dutyGuide(DUTY_INFO.DE, { departmentCode: "12063", regionCode: "12" });
		expect(brieselang.channels[0]?.key).toBe("chamber");
		expect(brieselang.channels.map((channel) => channel.number).filter(Boolean)).toContain(
			"22 8 33",
		);
		expect(brieselang.notes.map((note) => note.key)).toEqual(["fee"]);
	});

	it("lists every emergency number once", () => {
		for (const [, info] of MARKETS) {
			const numbers = dutyGuide(info, null).emergency.map((entry) => entry.number);
			expect(new Set(numbers).size).toBe(numbers.length);
		}
	});
});

describe("the page each place of a market has", () => {
	it("is the live rota where one covers the place", () => {
		expect(dutyPlaceLevel("CY", "1")).toBe("live");
		expect(dutyPlaceLevel("ES", "28")).toBe("live");
	});

	it("is the guide elsewhere in a market with pharmacy pages", () => {
		expect(dutyPlaceLevel("ES", "46")).toBe("guide");
		expect(dutyPlaceLevel("IT", "021")).toBe("guide");
		for (const country of ["FR", "GB", "CZ", "DE", "CH", "NL", "DK", "IS"]) {
			expect(dutyPlaceLevel(country, "x"), country).toBe("guide");
			expect(hasDutyPlacePages(country), country).toBe(true);
		}
	});

	it("is none below the hub in a market without pharmacy pages", () => {
		for (const country of ["AT", "BE", "FI", "LT", "PL", "SI"]) {
			expect(dutyPlaceLevel(country, "1"), country).toBeNull();
			expect(hasDutyPlacePages(country), country).toBe(false);
			expect(dutyInfoOf(country), country).not.toBeNull();
		}
	});

	it("links from the market's pharmacy listing", () => {
		expect(dutyPharmacyListingOf("fr")).toBe("pharmacie");
		expect(isDutyListing("FR", "pharmacie")).toBe(true);
		expect(isDutyListing("FR", "dentiste")).toBe(false);
		expect(isDutyListing("CY", "farmakeia")).toBe(true);
		expect(dutyPharmacyListingOf("XX")).toBeNull();
	});
});

import { describe, expect, it } from "vitest";
import { COUNTRY_ADAPTERS, COUNTRY_CODES } from "../country";
import { DUTY_MARKETS } from "../duty/markets";
import {
	API_COUNTRIES,
	API_MARKETS,
	type ApiMarket,
	apiCredit,
	apiDutySources,
	apiPlaceSources,
	apiRegisters,
	dutyCreditSources,
	paidReuseAllowed,
} from "./sources";

describe("the API's allow-list", () => {
	it("is closed by default: whatever it does not name is refused", () => {
		expect(paidReuseAllowed("FR", "a-source-nobody-read")).toBe(false);
		expect(paidReuseAllowed("XX", "annuaire-sante")).toBe(false);
		// Names every object has are not sources.
		expect(paidReuseAllowed("FR", "constructor")).toBe(false);
		expect(paidReuseAllowed("constructor", "annuaire-sante")).toBe(false);
		expect(() => apiCredit("FR", "a-source-nobody-read")).toThrow(RangeError);
		expect(apiRegisters("XX", "practitioner")).toEqual({});
		expect(apiPlaceSources("XX")).toEqual([]);
		expect(apiDutySources("XX")).toEqual([]);
	});

	it("serves nothing of Estonia nor Ireland, whose conditions do not allow it", () => {
		for (const country of ["EE", "IE"]) {
			const registries = COUNTRY_ADAPTERS[country as "EE" | "IE"]?.registries ?? [];
			expect(registries).not.toEqual([]);
			for (const registry of registries) {
				expect(paidReuseAllowed(country, registry.id), registry.id).toBe(false);
			}
			for (const countries of Object.values(API_COUNTRIES)) {
				expect(countries).not.toContain(country);
			}
		}
	});

	it("serves Spain's rotas only, since its directory mixes in lists without a licence", () => {
		expect(API_COUNTRIES.duty).toContain("ES");
		expect(API_COUNTRIES.practitioners).not.toContain("ES");
		expect(API_COUNTRIES.establishments).not.toContain("ES");
		expect(API_COUNTRIES.places).not.toContain("ES");
	});

	it("closes a register as soon as one of its sources is refused", () => {
		const market: ApiMarket = {
			sources: {
				open: { paidReuse: true, reference: "docs/a.md" },
				closed: { paidReuse: false, reference: "docs/a.md" },
			},
			registers: {
				GOOD: { kind: "practitioner", sources: ["open"] },
				MIXED: { kind: "practitioner", sources: ["open", "closed"] },
				UNKNOWN: { kind: "practitioner", sources: ["open", "unread"] },
				EMPTY: { kind: "practitioner", sources: [] },
				PLACE: { kind: "establishment", sources: ["open"] },
			},
			places: [],
		};
		expect(Object.keys(apiRegisters("ZZ", "practitioner", { ZZ: market }))).toEqual(["GOOD"]);
		expect(Object.keys(apiRegisters("ZZ", "establishment", { ZZ: market }))).toEqual(["PLACE"]);
	});

	it("gives every decision the document it was read in", () => {
		for (const [country, market] of Object.entries(API_MARKETS)) {
			for (const [source, rule] of Object.entries(market.sources)) {
				expect(rule.reference, `${country} ${source}`).toMatch(/^docs\/[a-z-]+\.md#[a-z-]+/);
			}
		}
	});

	it("names sources and countries that exist, each with a credit to print", () => {
		for (const [country, market] of Object.entries(API_MARKETS)) {
			expect(COUNTRY_CODES).toContain(country);
			for (const [source, rule] of Object.entries(market.sources)) {
				if (!rule.paidReuse) continue;
				const credit = apiCredit(country, source);
				expect(credit.id).toBe(source);
				expect(credit.attribution.length, source).toBeGreaterThan(3);
				expect(credit.licence, source).not.toMatch(/\bNC\b|non[- ]?commercial|no indicada/i);
			}
		}
	});

	it("gives every register and every place its sources' credits", () => {
		for (const [country, market] of Object.entries(API_MARKETS)) {
			const sources = [
				...Object.values(market.registers).flatMap((register) => register.sources),
				...market.places,
			];
			for (const source of sources) {
				expect(paidReuseAllowed(country, source), `${country} ${source}`).toBe(true);
			}
		}
	});

	it("serves only rotas a market shows, and credits the pages that complete them", () => {
		for (const country of API_COUNTRIES.duty) {
			const rotas = apiDutySources(country);
			expect(DUTY_MARKETS[country]?.sources).toEqual(expect.arrayContaining([...rotas]));
			for (const source of dutyCreditSources(rotas)) {
				expect(() => apiCredit(country, source)).not.toThrow();
			}
		}
		expect(dutyCreditSources(["cy-diimereyonta"])).toEqual(["cy-diimereyonta", "cy-farmakeia"]);
	});

	it("serves France's two registers apart: people and establishments", () => {
		expect(Object.keys(apiRegisters("FR", "practitioner"))).toEqual(["RPPS"]);
		expect(Object.keys(apiRegisters("FR", "establishment"))).toEqual(["FR-FINESS"]);
	});
});

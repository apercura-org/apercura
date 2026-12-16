import { describe, expect, it } from "vitest";
import {
	defaultPracticeSiteSections,
	normalizeSiret,
	PRACTICE_SITE_SECTIONS,
	parsePracticeSiteDomain,
	parsePracticeSiteSections,
	practiceSiteHost,
	practiceSiteSlugFor,
	practiceSiteSlugProblem,
} from "./practice-site";

describe("practiceSiteSlugProblem", () => {
	it("accepts one plain DNS label", () => {
		for (const slug of ["cabinet-martin", "abc", "3-rue-verte", "a".repeat(63)]) {
			expect(practiceSiteSlugProblem(slug), slug).toBeNull();
		}
	});

	it("refuses what a DNS label or a link could not hold", () => {
		for (const slug of ["", "ab", "a".repeat(64)]) {
			expect(practiceSiteSlugProblem(slug), slug).toBe("length");
		}
		for (const slug of [
			"Cabinet",
			"-cabinet",
			"cabinet-",
			"cabinet--martin",
			"xn--cabinet-cva",
			"cabinet.martin",
			"cabinet_martin",
			"cabinet martin",
			"cabinet/..",
			"cabinét",
			"cabinet\n",
		]) {
			expect(practiceSiteSlugProblem(slug), slug).toBe("format");
		}
	});

	it("keeps technical, brand and official names out of reach", () => {
		for (const slug of ["www", "admin", "apercura", "ameli", "samu", "mentions-legales"]) {
			expect(practiceSiteSlugProblem(slug), slug).toBe("reserved");
		}
	});
});

describe("practiceSiteSlugFor", () => {
	it("proposes an address that can be taken", () => {
		expect(practiceSiteSlugFor("Dr Ève Exemple-Ångström")).toBe("dr-eve-exemple-angstrom");
		const long = practiceSiteSlugFor(`${"exemple ".repeat(12)}fin`);
		expect(practiceSiteSlugProblem(long)).toBeNull();
	});

	it("proposes nothing rather than a refused one", () => {
		expect(practiceSiteSlugFor("Li")).toBe("");
		expect(practiceSiteSlugFor("Samu")).toBe("");
	});
});

describe("parsePracticeSiteSections", () => {
	it("keeps the stored order and choices", () => {
		const stored = [...defaultPracticeSiteSections()].reverse();
		expect(parsePracticeSiteSections(stored)).toEqual(stored);
	});

	it("drops what it does not know and adds what is missing, hidden", () => {
		const sections = parsePracticeSiteSections([
			{ kind: "fees", visible: true },
			{ kind: "fees", visible: false },
			{ kind: "reviews", visible: true },
			null,
			"hours",
		]);
		expect(sections.map((section) => section.kind).sort()).toEqual(
			[...PRACTICE_SITE_SECTIONS].sort(),
		);
		expect(sections.filter((section) => section.visible)).toEqual([
			{ kind: "fees", visible: true },
		]);
		expect(parsePracticeSiteSections("not a list")).toHaveLength(PRACTICE_SITE_SECTIONS.length);
	});
});

describe("normalizeSiret", () => {
	it("reads a SIRET as it is usually written", () => {
		// Synthetic numbers with a valid key.
		expect(normalizeSiret("000 000 001 00008")).toBe("00000000100008");
		expect(normalizeSiret("356 000 000 00048")).toBe("35600000000048");
		expect(normalizeSiret("356 000 000 00009")).toBeNull();
		expect(normalizeSiret("35600000000001")).toBe("35600000000001");
	});

	it("refuses another number", () => {
		for (const value of ["", "123", "00000000000000", "00000000100009", "0000000010000a"]) {
			expect(normalizeSiret(value), value).toBeNull();
		}
	});
});

describe("parsePracticeSiteDomain", () => {
	it("reads a domain name", () => {
		expect(parsePracticeSiteDomain(" Sites.Example.org ")).toBe("sites.example.org");
		expect(parsePracticeSiteDomain("sites.localhost")).toBe("sites.localhost");
	});

	it("refuses anything else", () => {
		for (const value of [
			undefined,
			"",
			"org",
			"https://sites.example.org",
			"sites.example.org:443",
			"*.sites.example.org",
			"sites.example.org/x",
			"192.0.2.1",
		]) {
			expect(parsePracticeSiteDomain(value), String(value)).toBeNull();
		}
	});
});

describe("practiceSiteHost", () => {
	const domain = "sites.example.org";

	it("reads the address before the domain", () => {
		for (const host of [
			"cabinet-martin.sites.example.org",
			"Cabinet-Martin.SITES.example.org",
			"cabinet-martin.sites.example.org:8443",
			"cabinet-martin.sites.example.org.",
			"cabinet-martin.sites.example.org.:443",
		]) {
			expect(practiceSiteHost(host, domain), host).toEqual({ slug: "cabinet-martin" });
		}
	});

	it("answers for the whole domain, even a name no site can have", () => {
		for (const host of [
			"sites.example.org",
			"www.sites.example.org",
			"a.cabinet-martin.sites.example.org",
			"xn--cabinet-cva.sites.example.org",
			"-cabinet.sites.example.org",
			"ab.sites.example.org",
			"_dmarc.sites.example.org",
		]) {
			expect(practiceSiteHost(host, domain), host).toBe("unknown");
		}
	});

	it("leaves every other host alone, hostile values included", () => {
		for (const host of [
			null,
			undefined,
			"",
			"example.org",
			"www.example.org",
			"cabinetsites.example.org",
			"cabinet.sites.example.org.evil.example",
			"evil.example/.sites.example.org",
			"evil.example#.sites.example.org",
			"evil.example?.sites.example.org",
			"evil@cabinet.sites.example.org",
			"cabinet.sites.example.org, evil.example",
			"cabinet.sites.example.org evil.example",
			"cabinet.sites.example.org\r\nX-Evil: 1",
			"cabinet.sites.example.org:80:80",
			"cabinet.sites.example.org:port",
			"%63abinet.sites.example.org",
			"cabinét.sites.example.org",
			"[::1]",
			`${"a".repeat(300)}.sites.example.org`,
		]) {
			expect(practiceSiteHost(host, domain), String(host)).toBeNull();
		}
	});

	it("does nothing without the setting", () => {
		expect(practiceSiteHost("cabinet.sites.example.org", null)).toBeNull();
	});
});

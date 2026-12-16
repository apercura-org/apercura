import { defaultPracticeSiteSections } from "@apercura/core/practice-site";
import { describe, expect, it } from "vitest";
import { type PracticeSiteInput, practiceSiteSchema } from "./practice-site-schema";

const SITE: PracticeSiteInput = {
	slug: "cabinet-exemple",
	theme: "paper",
	sections: defaultPracticeSiteSections(),
	welcome: null,
	legalName: "Camille Exemple",
	legalAddress: "1 rue de l’Exemple\n99999 Exempleville",
	legalSiret: null,
	legalConfirmed: true,
};

const issues = (patch: Partial<Record<keyof PracticeSiteInput, unknown>>) => {
	const parsed = practiceSiteSchema.safeParse({ ...SITE, ...patch });
	return parsed.success
		? []
		: parsed.error.issues.map((issue) => `${String(issue.path[0])}: ${issue.message}`);
};

describe("practiceSiteSchema", () => {
	it("normalizes what its owner typed", () => {
		expect(
			practiceSiteSchema.parse({
				...SITE,
				slug: " Cabinet-Exemple ",
				welcome: "  Bienvenue.\r\n\r\n\r\n\r\nÀ bientôt. ",
				legalSiret: "000 000 001 00008",
			}),
		).toMatchObject({
			slug: "cabinet-exemple",
			welcome: "Bienvenue.\n\nÀ bientôt.",
			legalSiret: "00000000100008",
			legalAddress: "1 rue de l’Exemple\n99999 Exempleville",
		});
		expect(practiceSiteSchema.parse({ ...SITE, welcome: "  ", legalSiret: "" })).toMatchObject({
			welcome: null,
			legalSiret: null,
		});
	});

	it("names the field and the reason", () => {
		expect(issues({ slug: "a" })).toEqual(["slug: slug.length"]);
		expect(issues({ slug: "cabinet martin" })).toEqual(["slug: slug.format"]);
		expect(issues({ slug: "www" })).toEqual(["slug: slug.reserved"]);
		expect(issues({ legalSiret: "00000000100009" })).toEqual(["legalSiret: siret"]);
		expect(issues({ welcome: "a".repeat(2001) })).toEqual(["welcome: tooLong"]);
		expect(issues({ welcome: "<script>alert(1)</script>" })).toEqual(["welcome: markup"]);
		expect(issues({ legalName: "<b>Exemple</b>" })).toEqual(["legalName: markup"]);
	});

	it("confirms only complete legal facts, and lets a draft wait", () => {
		expect(issues({ legalName: " ", legalAddress: null })).toEqual([
			"legalName: required",
			"legalAddress: required",
		]);
		expect(issues({ legalName: null, legalAddress: null, legalConfirmed: false })).toEqual([]);
	});

	it("takes every section once", () => {
		const sections = defaultPracticeSiteSections();
		expect(issues({ sections: sections.slice(1) })).toHaveLength(1);
		expect(issues({ sections: [...sections.slice(1), sections[1]] })).toHaveLength(1);
		expect(issues({ theme: "neon" })).toHaveLength(1);
	});
});

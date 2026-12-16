import { TERRITORY_LIMITS } from "@apercura/core/territories";
import { describe, expect, it } from "vitest";
import { territoryContentSchema, territorySetupSchema } from "./territory-schema";

const content = {
	introduction: null,
	website: null,
	contactName: null,
	contactEmail: null,
	contactPhone: null,
};
const problem = (over: Partial<Record<keyof typeof content, string>>) => {
	const parsed = territoryContentSchema.safeParse({ ...content, ...over });
	return parsed.success ? null : parsed.error.issues.map(({ message }) => message);
};

describe("what a territory writes", () => {
	it("stores an empty field as none and normalizes the others", () => {
		expect(
			territoryContentSchema.parse({
				introduction: "  ## Titre\r\n\r\n\r\n\r\nUn texte.  ",
				website: "www.example.org",
				contactName: "   ",
				contactEmail: " contact@example.org ",
				contactPhone: "01 99 00 00 01",
			}),
		).toEqual({
			introduction: "## Titre\n\nUn texte.",
			website: "https://www.example.org/",
			contactName: null,
			contactEmail: "contact@example.org",
			contactPhone: "+33199000001",
		});
	});

	it("refuses markup, a text too long and what is no address", () => {
		expect(problem({ introduction: "<b>Titre</b>" })).toEqual(["markup"]);
		expect(problem({ introduction: "a".repeat(TERRITORY_LIMITS.introduction + 1) })).toEqual([
			"tooLong",
		]);
		expect(problem({ website: "javascript:alert(1)" })).toEqual(["website"]);
		expect(problem({ contactEmail: "contact" })).toEqual(["email"]);
		expect(problem({ contactPhone: "12" })).toEqual(["phone"]);
	});
});

describe("what an administrator sets", () => {
	it("takes official codes, and nothing that is none", () => {
		const setup = { name: "Pays d’Exemple", slug: "pays-exemple", places: "29, 2A004\n974" };
		expect(territorySetupSchema.safeParse(setup).success).toBe(true);
		expect(territorySetupSchema.safeParse({ ...setup, places: "Brest" }).success).toBe(false);
		expect(territorySetupSchema.safeParse({ ...setup, slug: "Pays Exemple" }).success).toBe(false);
		expect(territorySetupSchema.safeParse({ ...setup, name: " " }).success).toBe(false);
	});
});

import { describe, expect, it, vi } from "vitest";
import { institutionalMetadata } from "./institutional";
import { DESCRIPTION_MAX } from "./seo";

const LONG =
	"Conditions d’utilisation des pages suisses d’Apercura : un annuaire gratuit et factuel des " +
	"établissements de santé, tiré des registres publics des cantons, sans avis ni classement, " +
	"sans publicité, avec le droit de rectification et de retrait.";

vi.mock("next-intl/server", () => ({
	getTranslations: async () => (key: string) => (key === "metaDescription" ? LONG : key),
}));

describe("institutionalMetadata", () => {
	it("fits a long description in DESCRIPTION_MAX, cut at a word boundary", async () => {
		expect(LONG.length).toBeGreaterThan(DESCRIPTION_MAX);
		const metadata = await institutionalMetadata(
			Promise.resolve({ locale: "fr-CH" }),
			"TermsCh",
			"/conditions",
		);
		const description = String(metadata.description);
		expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
		expect(description.endsWith("…")).toBe(true);
		expect(LONG.startsWith(description.slice(0, -1))).toBe(true);
		expect(LONG[description.length - 1]).toBe(" ");
		expect(metadata.openGraph?.description).toBe(description);
	});
});

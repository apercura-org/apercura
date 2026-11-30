import { describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { LOCALES, marketOf } from "~/i18n/locales";
import { aboutReadsMarketTexts, institutionalMetadata, OWN_ABOUT_MARKETS } from "./institutional";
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

/** France's registers, which only France's about page may name. */
const FRENCH_SOURCES = /FINESS|Annuaire Santé|Assurance Maladie/;

describe("the about page's texts", () => {
	it("are France's sources on France's pages only, every other market reading its own", () => {
		for (const locale of LOCALES) {
			const about = messagesFor(locale).AboutPage;
			const own = JSON.stringify(about.sections);
			if (marketOf(locale) === "FR") {
				expect(aboutReadsMarketTexts(locale), locale).toBe(false);
				expect(own, locale).toMatch(FRENCH_SOURCES);
			} else if (OWN_ABOUT_MARKETS.has(marketOf(locale))) {
				// A catalog of the market's own writes its about page for its own sources.
				expect(own, locale).not.toMatch(FRENCH_SOURCES);
			} else {
				// A borrowed language catalog: its about text is France's, so the page reads
				// the market-neutral texts, which name no register of their own.
				expect(aboutReadsMarketTexts(locale), locale).toBe(true);
				expect(own, locale).toMatch(FRENCH_SOURCES);
				expect(JSON.stringify(about.market), locale).not.toMatch(FRENCH_SOURCES);
			}
		}
	});
});

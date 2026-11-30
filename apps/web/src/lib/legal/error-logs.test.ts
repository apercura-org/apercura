import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import {
	CATALOG_LANGUAGES,
	LOCALES,
	type Locale,
	MARKET_COUNTRIES,
	type MarketCountry,
	marketOf,
} from "~/i18n/locales";
import { LEGAL_MARKETS } from "./markets";
import { ERROR_LOGS_PROSE } from "./markets/shared";
import type { LegalContext, Messages } from "./pages";

/*
 * Every market's privacy notice says what the technical error logs hold, why, where and for how
 * long (`errorLogsSection`), in each language its pages are read in: a page without the section
 * would hide a processing, and one that fell back to English or to a key would not inform.
 */

/** The `Institutional` messages of a locale, failing on any message the catalog lacks. */
function institutional(locale: Locale): Messages {
	return createTranslator({
		locale,
		messages: messagesFor(locale),
		namespace: "Institutional",
		onError: (error) => {
			throw error;
		},
	}) as unknown as Messages;
}

/** The error logs section's heading and paragraphs, as the locale's privacy page prints them. */
async function render(locale: Locale): Promise<{ heading: string; body: string[] }> {
	const ctx = {
		locale,
		messages: async (namespace: string) => {
			expect(namespace).toBe("Institutional");
			return institutional(locale);
		},
	} as unknown as LegalContext;
	return {
		heading: await ERROR_LOGS_PROSE.heading(ctx),
		body: await ERROR_LOGS_PROSE.body(ctx),
	};
}

/** The locales a market's pages are read in (France's interface translations included). */
const localesOf = (country: MarketCountry) =>
	LOCALES.filter((locale) => marketOf(locale) === country);

describe("the error logs section", () => {
	it.each(MARKET_COUNTRIES)("is on the privacy page of %s", (country) => {
		const sections = LEGAL_MARKETS[country].pages.privacy.sections;
		const found = sections.filter((section) => section.prose === ERROR_LOGS_PROSE);
		expect(found).toHaveLength(1);
		expect(found[0]?.draftOnly).toBeUndefined();
		// One anchor per page: the section's must not collide with another's.
		const ids = sections.map((section) => section.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("is read by every locale of every market", () => {
		expect(MARKET_COUNTRIES.flatMap(localesOf).sort()).toEqual([...LOCALES].sort());
	});

	const english = render("en");

	it.each(LOCALES)("prints its whole text in %s", async (locale) => {
		const { heading, body } = await render(locale);
		// The intro, what is recorded, what never is, then the basis, the storage, the retention.
		expect(body).toHaveLength(6);
		for (const text of [heading, ...body]) {
			expect(text.trim()).not.toBe("");
			expect(text).not.toMatch(/errorLogs\.|Institutional\./);
		}
		expect(body.join(" ")).toContain("Bugsink");
		expect(body.join(" ")).toMatch(/\b30\b/);
		if (CATALOG_LANGUAGES[locale] !== "en") {
			// Written in the page's language, never the English source.
			const source = await english;
			expect(heading).not.toBe(source.heading);
			for (const [index, text] of body.entries()) expect(text).not.toBe(source.body[index]);
		}
	});

	it("cites the UK GDPR on the UK's pages only, and the GDPR in Ireland and Malta", async () => {
		const basis = async (locale: Locale) => (await render(locale)).body[3];
		expect(await basis("en-GB")).toContain("UK GDPR");
		for (const locale of ["en", "en-IE", "en-MT"] as const) {
			expect(await basis(locale)).toContain("GDPR article 6(1)(f)");
			expect(await basis(locale)).not.toContain("UK GDPR");
		}
	});

	it("cites the Swiss data protection act on Switzerland's pages", async () => {
		const basis = async (locale: Locale) => (await render(locale)).body[3];
		expect(await basis("de-CH")).toMatch(/\bDSG\b.*\bDSGVO\b/);
		expect(await basis("fr-CH")).toMatch(/\bnLPD\b.*\bRGPD\b/);
		expect(await basis("it-CH")).toMatch(/\bnLPD\b.*\bGDPR\b/);
		for (const locale of ["de-AT", "de-DE", "fr", "fr-BE", "it-IT"] as const) {
			expect(await basis(locale)).not.toMatch(/\bDSG\b|LPD/);
		}
	});
});

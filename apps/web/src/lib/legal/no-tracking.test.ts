import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import {
	CATALOG_LANGUAGES,
	LOCALES,
	type Locale,
	MARKET_COUNTRIES,
	marketOf,
} from "~/i18n/locales";
import { getPillars } from "~/lib/pillars";
import { LEGAL_MARKETS } from "./markets";
import { NO_TRACKING_PROSE } from "./markets/shared";
import type { LegalContext, Messages } from "./pages";

/*
 * "No tracking" (#316) is promised in three places, in every language: the home's pillar, the
 * about page's section and every market's privacy notice. The browser side is checked by
 * e2e/no-tracking.spec.ts; this checks the words: present everywhere, in the page's language,
 * and never describing a cookie the site does not set.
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

/** The section's heading and paragraphs, as the locale's privacy page prints them. */
async function render(locale: Locale, audience: boolean) {
	const ctx = {
		locale,
		env: { hdsHost: null, audience },
		messages: async (namespace: string) => {
			expect(namespace).toBe("Institutional");
			return institutional(locale);
		},
	} as unknown as LegalContext;
	return {
		heading: await NO_TRACKING_PROSE.heading(ctx),
		body: await NO_TRACKING_PROSE.body(ctx),
	};
}

/** Booking platforms the texts must never name. */
const COMPETITORS =
	/doctolib|maiia|keldoc|qare|jameda|docplanner|znanylekarz|doktortakvimi|miodottore|doctoralia|zocdoc|kry\b|livi\b/i;

/**
 * The language cookie, in every language the privacy pages are written in: the site sets none
 * (`localeCookie: false`, ~/i18n/routing.ts), so no page may describe one.
 */
const LANGUAGE_COOKIE =
	/chosen language|langue choisie|gewählte Sprache|idioma elegido|lingua scelta|γλώσσα που επιλέχθηκε|zvolený jazyk|valitud keel|valittu kieli|odabrani jezik|pasirinkta kalba|izvēlētā valoda|gekozen taal|valgt språk|wybrany język|valda språket|izbrani jezik/i;

describe("the privacy notices' no tracking section", () => {
	it.each(MARKET_COUNTRIES)(
		"is on the privacy page of %s, before the audience measurement",
		(country) => {
			const sections = LEGAL_MARKETS[country].pages.privacy.sections;
			const index = sections.findIndex((section) => section.prose === NO_TRACKING_PROSE);
			expect(sections.filter((section) => section.prose === NO_TRACKING_PROSE)).toHaveLength(1);
			expect(sections[index]?.draftOnly).toBeUndefined();
			expect(sections[index]?.when).toBeUndefined();
			// Its last paragraph points to the measurement "below".
			expect(sections[index + 1]?.prose).toBe("audience");
			const ids = sections.map((section) => section.id);
			expect(new Set(ids).size).toBe(ids.length);
		},
	);

	const english = render("en", true);

	it.each(LOCALES)(
		"prints its whole text in %s, the measurement's line only when it is on",
		async (locale) => {
			const off = await render(locale, false);
			const on = await render(locale, true);
			// No account nor cookie, the theme on the device, the map tiles, health data.
			expect(off.body).toHaveLength(4);
			expect(on.body).toHaveLength(5);
			expect(on.body.slice(0, 4)).toEqual(off.body);
			for (const text of [on.heading, ...on.body]) {
				expect(text.trim()).not.toBe("");
				expect(text).not.toMatch(/noTracking\.|Institutional\./);
				expect(text).not.toMatch(COMPETITORS);
			}
			expect(on.body.join(" ")).toMatch(/\b24\b|IP/);
			if (CATALOG_LANGUAGES[locale] !== "en") {
				const source = await english;
				expect(on.heading).not.toBe(source.heading);
				for (const [index, text] of on.body.entries()) expect(text).not.toBe(source.body[index]);
			}
		},
	);

	it.each(LOCALES)("never describes a language cookie on the %s privacy page", (locale) => {
		const namespace = LEGAL_MARKETS[marketOf(locale)].pages.privacy.namespace;
		const text = JSON.stringify((messagesFor(locale) as Record<string, unknown>)[namespace]);
		expect(text.length).toBeGreaterThan(100);
		expect(text).not.toMatch(LANGUAGE_COOKIE);
	});
});

describe("the no tracking pillar and about section", () => {
	const english = messagesFor("en");

	it("is one of the home's commitments, whatever the hosting", () => {
		for (const host of [undefined, "Clever Cloud"]) {
			expect(getPillars(host).map((pillar) => pillar.key)).toContain("noTracking");
		}
	});

	it.each(LOCALES)("is written in %s, naming no competitor", (locale) => {
		const messages = messagesFor(locale);
		const pillar = messages.HomePage.pillars.noTracking;
		const about = messages.AboutPage.sections.noTracking;
		const texts = [pillar.title, pillar.description, about.heading, ...about.body, ...about.list];
		for (const text of texts) {
			expect(text.trim()).not.toBe("");
			expect(text).not.toMatch(COMPETITORS);
		}
		// The about page lists the rules: cookies and account, scripts, health data, the
		// measurement, the device, the maps.
		expect(about.list).toHaveLength(6);
		expect(messages.AboutPage.links.privacy.trim()).not.toBe("");
		if (CATALOG_LANGUAGES[locale] !== "en") {
			expect(pillar.description).not.toBe(english.HomePage.pillars.noTracking.description);
			expect(about.list).not.toEqual(english.AboutPage.sections.noTracking.list);
		}
	});
});

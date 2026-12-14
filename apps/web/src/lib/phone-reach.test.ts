import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import { LOCALES, type Locale } from "~/i18n/locales";
import type { ActivityPayload, PractitionerPayload, SitePayload } from "~/server/queries/types";
import {
	marketPhoneReach,
	pageShowsPhone,
	phoneArg,
	phoneReach,
	rowsPhoneArg,
} from "./phone-reach";

/** A page's payload with one place of each given phone (null: none published). */
function payload(
	phones: (string | null)[],
	profile: Partial<NonNullable<PractitionerPayload["profile"]>> | null = null,
): PractitionerPayload {
	const activities = phones.map(
		(phone, index): ActivityPayload => ({
			id: index + 1,
			practiceKind: "office",
			modeCode: null,
			roleCode: null,
			sectorCode: null,
			isPrimary: index === 0,
			site: { id: index + 1, kind: "office", phone, phoneKind: null } as SitePayload,
		}),
	);
	return {
		country: "LT",
		activities,
		profile: profile ? ({ showPhone: true, ...profile } as PractitionerPayload["profile"]) : null,
	} as PractitionerPayload;
}

describe("phoneReach", () => {
	it("says most from half the pages on, some from one in twenty, else none", () => {
		expect(phoneReach({ pages: 100, withPhone: 50 })).toBe("most");
		expect(phoneReach({ pages: 100, withPhone: 49 })).toBe("some");
		expect(phoneReach({ pages: 100, withPhone: 5 })).toBe("some");
		expect(phoneReach({ pages: 100, withPhone: 4 })).toBe("none");
		expect(phoneReach({ pages: 6770, withPhone: 0 })).toBe("none");
	});

	it("promises nothing for no pages at all (before the first import)", () => {
		expect(phoneReach({ pages: 0, withPhone: 0 })).toBe("none");
	});
});

describe("marketPhoneReach", () => {
	it("says most where phones are spread over every kind of place (France, about two thirds)", () => {
		expect(
			marketPhoneReach({
				pages: 300,
				withPhone: 200,
				listings: {
					"medecin-generaliste": { pages: 200, withPhone: 130 },
					"chirurgien-dentiste": { pages: 100, withPhone: 70 },
				},
			}),
		).toBe("most");
	});

	it("says some where a large kind has none, however many others do (Latvia, two thirds too)", () => {
		expect(
			marketPhoneReach({
				pages: 300,
				withPhone: 200,
				listings: {
					aptiekas: { pages: 200, withPhone: 200 },
					"gimenes-arstu-prakses": { pages: 80, withPhone: 0 },
					slimnicas: { pages: 20, withPhone: 0 },
				},
			}),
		).toBe("some");
	});

	it("leaves a small kind without phones aside", () => {
		expect(
			marketPhoneReach({
				pages: 1000,
				withPhone: 900,
				listings: {
					apteke: { pages: 990, withPhone: 900 },
					bolnice: { pages: 10, withPhone: 0 },
				},
			}),
		).toBe("most");
	});

	it("says none where no page has a phone (Lithuania, Slovenia, Croatia)", () => {
		expect(
			marketPhoneReach({
				pages: 6770,
				withPhone: 0,
				listings: { ligonines: { pages: 6770, withPhone: 0 } },
			}),
		).toBe("none");
	});
});

describe("rowsPhoneArg", () => {
	it("names phones only when most rows give one", () => {
		expect(rowsPhoneArg([{ phone: "+37052000000" }, { phone: null }])).toBe("yes");
		expect(rowsPhoneArg([{ phone: "+37052000000" }, { phone: null }, { phone: null }])).toBe("no");
		expect(rowsPhoneArg([])).toBe("no");
	});
});

describe("pageShowsPhone", () => {
	it("is true when a place of the page has a number", () => {
		expect(pageShowsPhone(payload([null, "+37052000000"]))).toBe(true);
		expect(phoneArg(pageShowsPhone(payload([null, "+37052000000"])))).toBe("yes");
	});

	it("is false when no place has one, or when the owner hides it", () => {
		expect(pageShowsPhone(payload([null]))).toBe(false);
		expect(pageShowsPhone(payload(["+37052000000"], { showPhone: false }))).toBe(false);
	});
});

/**
 * A phone, a call or a switchboard, in every language of the catalogs: what a text must not name
 * for a page, a listing or a search without one.
 */
const PHONE_WORDS = new RegExp(
	[
		"phone",
		"\\bcall",
		"switchboard",
		"t[ée]l[ée]ph",
		"tel[ée]f",
		"\\btel\\.",
		"τηλ",
		"καλέστε",
		"tālr",
		"zvan",
		"puhel",
		"\\bsoit",
		"vaihde",
		"appel",
		"standard",
		"\\brufen\\b",
		"zentrale",
		"llam",
		"centralit",
		"chiam",
		"centralin",
		"zavol",
		"ústředn",
		"helist",
		"zadzw",
		"centrala",
		"\\bring\\b",
		"sentralbord",
		"växel",
		"skamb",
		"registratūr",
		"pokli",
		"nazov",
		"\\bbel\\b",
		"centrale",
		"\\bsím",
		"hring",
		"skiptiborð",
	].join("|"),
	"iu",
);

/** The arguments every page-level text may read, with neutral values. */
const VALUES = {
	name: "Name",
	occupation: "kind",
	listing: "Kind",
	place: "Place",
	placeAt: "in Place",
	placeOf: "of Place",
	count: 3,
	page: 2,
	pages: 4,
	first: "A",
	last: "B",
};

/** The texts that print a phone only when there is one, by namespace. */
const PAGE_TEXTS = {
	PractitionerPage: [
		"metaDescription",
		"metaDescriptionPlace",
		"metaDescriptionBookable",
		"metaDescriptionBookablePlace",
	],
	Listing: ["metaDescription", "hubMetaDescription"],
	Establishment: ["metaDescription"],
	SearchPage: ["bookingNotOpen", "bookingOpenSome"],
} as const;

describe.each(LOCALES)("the %s texts of a page without a phone", (locale: Locale) => {
	const messages = messagesFor(locale);

	it.each(Object.entries(PAGE_TEXTS))("in %s name no phone", (namespace, keys) => {
		const t = createTranslator({ locale, messages, namespace: namespace as never });
		for (const key of keys) {
			for (const fees of ["sector", "other"]) {
				const text = t(key as never, { ...VALUES, fees, phone: "no" } as never) as string;
				expect(text, `${namespace}.${key} (${fees})`).not.toMatch(PHONE_WORDS);
			}
		}
	});

	it("say how to reach a place without promising a call where no page has a phone", () => {
		const t = createTranslator({ locale, messages, namespace: "HomePage" });
		expect(t("howItWorks.contact.title", { phones: "none" })).not.toMatch(PHONE_WORDS);
		expect(t("howItWorks.contact.body", { phones: "none" })).not.toMatch(PHONE_WORDS);
	});
});

describe("a page with a phone", () => {
	it("still names it, in English (UK), Spanish, Czech, Latvian and Icelandic", () => {
		const cases: [Locale, string, string][] = [
			["en-GB", "PractitionerPage", "metaDescription"],
			["es-ES", "PractitionerPage", "metaDescription"],
			["es-ES", "Listing", "hubMetaDescription"],
			["cs-CZ", "Listing", "metaDescription"],
			["lv-LV", "PractitionerPage", "metaDescription"],
			["is-IS", "PractitionerPage", "metaDescription"],
			["is-IS", "Listing", "hubMetaDescription"],
		];
		for (const [locale, namespace, key] of cases) {
			const t = createTranslator({
				locale,
				messages: messagesFor(locale),
				namespace: namespace as never,
			});
			const text = t(key as never, { ...VALUES, fees: "other", phone: "yes" } as never) as string;
			expect(text, `${locale} ${namespace}.${key}`).toMatch(PHONE_WORDS);
		}
		const home = createTranslator({
			locale: "lt-LT",
			messages: messagesFor("lt-LT"),
			namespace: "HomePage",
		});
		expect(home("howItWorks.contact.body", { phones: "most" })).toMatch(PHONE_WORDS);
	});
});

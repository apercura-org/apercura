import { DUTY_INFO, dutyGuide } from "@apercura/core/duty";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { placeText } from "~/lib/places";
import { DESCRIPTION_MAX, TITLE_MAX } from "~/lib/seo";
import { type DutyGuideData, dutyGuideMetadata, dutyScopeOf, guideAreas } from "./duty-guide";
import type { NearbyPlace } from "./queries/landing";

vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));
vi.mock("./queries/landing", () => ({ getLandingPage: async () => null }));

/** A place's guide data, with `count` pharmacies in the directory. */
const data = (
	country: keyof typeof DUTY_INFO,
	scope: Parameters<typeof dutyGuide>[1],
	count: number,
) =>
	({
		guide: dutyGuide(DUTY_INFO[country], scope),
		listingSlug: "pharmacie",
		landing: null,
		count,
	}) as DutyGuideData;

const COMMUNE = {
	pathname: "/pharmacie-de-garde/[dept]/[commune]",
	params: { dept: "69-rhone", commune: "lyon" },
} as const;

/** The title candidates the commune page passes, as the catalog of `locale` words them. */
function titles(locale: Locale, place: string) {
	const t = createTranslator({ locale, messages: messagesFor(locale), namespace: "DutyInfo" });
	const text = placeText(place, locale);
	return [t("metaTitle", text), t("metaTitleShort", text)];
}

describe("the metadata of a guide page of on-duty pharmacies", () => {
	it("is indexed with a pharmacy page, titled as the market searches it, canonical its own", async () => {
		const metadata = await dutyGuideMetadata({
			locale: "fr",
			country: "FR",
			href: COMMUNE,
			titles: titles("fr", "Lyon"),
			place: placeText("Lyon (69)", "fr"),
			data: data("FR", { departmentCode: "69", regionCode: "84" }, 3),
			indexable: true,
		});
		expect(metadata.robots).toMatchObject({ index: true });
		expect(String(metadata.alternates?.canonical)).toMatch(
			/\/fr\/pharmacie-de-garde\/69-rhone\/lyon$/,
		);
		expect(String(metadata.title)).toBe(
			"Pharmacie de garde à Lyon : ce soir, la nuit et le dimanche",
		);
		const description = String(metadata.description);
		expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
		// The number of pharmacies and the main official channel (3237, confirmed in the Rhône).
		expect(description).toMatch(/3/);
		expect(description).toMatch(/3237/);
	});

	it("is not indexed without a pharmacy page, and has no hreflang then", async () => {
		const metadata = await dutyGuideMetadata({
			locale: "fr",
			country: "FR",
			href: COMMUNE,
			titles: titles("fr", "Villeurbanne"),
			place: placeText("Villeurbanne (69)", "fr"),
			data: data("FR", { departmentCode: "69", regionCode: "84" }, 0),
			indexable: false,
		});
		expect(metadata.robots).toMatchObject({ index: false });
		expect(metadata.alternates?.languages).toBeUndefined();
	});

	it.each([
		["de-DE", "DE", "Jena", "Notdienst-Apotheke Jena: heute, nachts und am Wochenende", "22 8 33"],
		["it-IT", "IT", "Bolzano", "Farmacia di turno a Bolzano", null],
		["es-ES", "ES", "Valencia", "Farmacia de guardia en Valencia", null],
		["en-GB", "GB", "Stockton-on-Tees", "On-duty pharmacy in Stockton-on-Tees", null],
	] as const)(
		"in %s, titles and describes the page in the market's words",
		async (locale, country, place, title, number) => {
			const scope =
				country === "DE"
					? { departmentCode: "12063", regionCode: "12" }
					: country === "IT"
						? { departmentCode: "021", regionCode: "04" }
						: country === "ES"
							? { departmentCode: "46", regionCode: "10" }
							: { departmentCode: "E06000004", regionCode: "E12000001" };
			const metadata = await dutyGuideMetadata({
				locale,
				country,
				href: COMMUNE,
				titles: titles(locale, place),
				place: placeText(place, locale),
				data: data(country, scope, 2),
				indexable: true,
			});
			expect(String(metadata.title)).toBe(title);
			expect(String(metadata.title).length).toBeLessThanOrEqual(TITLE_MAX);
			expect(String(metadata.description).length).toBeLessThanOrEqual(DESCRIPTION_MAX);
			if (number) expect(String(metadata.description)).toContain(number);
		},
	);
});

describe("the places a guide page links to", () => {
	const place = (code: string, kind: NearbyPlace["kind"], count: number): NearbyPlace => ({
		id: Number(code.replace(/\D/g, "")) || 1,
		kind,
		code,
		name: code,
		slug: code,
		departmentCode: kind === "department" ? code : "28",
		practitionerCount: count,
		indexable: true,
		departmentSlug: "x",
	});

	it("leaves out the places a rota covers, and those without a pharmacy", () => {
		const areas = guideAreas("ES", [
			place("28", "department", 40),
			place("46", "department", 12),
			place("03", "department", 0),
		]);
		expect(areas.map((area) => area.code)).toEqual(["46"]);
	});

	it("reads a region's channels on a region's page", () => {
		expect(
			dutyScopeOf({
				id: 1,
				kind: "region",
				code: "GE",
				name: "Genève",
				slug: "geneve",
				departmentCode: null,
			}),
		).toEqual({ departmentCode: null, regionCode: "GE" });
		expect(
			dutyScopeOf({
				id: 2,
				kind: "department",
				code: "2500",
				name: "Genève",
				slug: "canton-de-geneve",
				departmentCode: "2500",
				regionCode: "GE",
			}),
		).toEqual({ departmentCode: "2500", regionCode: "GE" });
	});
});

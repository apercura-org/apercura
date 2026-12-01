import { describe, expect, it } from "vitest";
import { allAtListingSlugs } from "./at";
import { allChListingSlugs } from "./ch";
import { allCzListingSlugs } from "./cz";
import { allDeTaxonomySlugs } from "./de";
import { allEeTaxonomySlugs } from "./ee";
import { allEsTaxonomySlugs } from "./es";
import {
	allFiListingSlugs,
	allFiTaxonomySlugs,
	FI_CHILD_HEALTH,
	FI_DENTAL,
	FI_EMERGENCY,
	FI_HEALTH_CENTRE,
	FI_HOSPITAL,
	FI_KIND_SLUGS,
	FI_LABORATORY,
	FI_MENTAL_HEALTH,
	FI_ORGANISER_BUSINESS_IDS,
	FI_PROFESSIONS,
	FI_PUBLIC_ORGANIZATION_TYPES,
	FI_REHABILITATION,
	FI_RESERVED_SEGMENTS,
	type FiService,
	fiKindSlugOf,
	fiListingSlugFor,
	fiLocationKind,
	fiProfessionOfListingSlug,
	isFiHealthService,
	isFiListingSlug,
	isFiPublicOrganiser,
	isFiSpecialisedCareOrganiser,
} from "./fi";
import { allListingSlugs } from "./fr";
import { allGbListingSlugs } from "./gb";
import { allItListingSlugs } from "./it";
import { allPlListingSlugs } from "./pl";

const service = (...classes: string[]): FiService => ({ classes, name: null });
const doctor = service("P5", "P5.1");

describe("the Finnish taxonomy", () => {
	it("tells a location's kind by its name, in Finnish or Swedish", () => {
		expect(fiLocationKind(["Hervannan terveysasema"], [doctor])).toBe(FI_HEALTH_CENTRE);
		expect(fiLocationKind(["Sysmän sote-keskus"], [doctor])).toBe(FI_HEALTH_CENTRE);
		expect(fiLocationKind(["Hälsostationen i Jakobstad"], [doctor])).toBe(FI_HEALTH_CENTRE);
		expect(fiLocationKind(["Keskustan hammashoitola"], [doctor])).toBe(FI_DENTAL);
		expect(fiLocationKind(["Kampin neuvola"], [doctor])).toBe(FI_CHILD_HEALTH);
		expect(fiLocationKind(["Tays Keskussairaala, yhteispäivystys Acuta"], [doctor])).toBe(
			FI_EMERGENCY,
		);
		expect(fiLocationKind(["Lasten tehovalvontaosasto, Tays Keskussairaala"], [doctor])).toBe(
			FI_HOSPITAL,
		);
		expect(fiLocationKind(["Kauhajoen psykiatrinen poliklinikka"], [doctor])).toBe(
			FI_MENTAL_HEALTH,
		);
		expect(fiLocationKind(["Lasten ja nuorten kuntoutuksen palvelupiste"], [doctor])).toBe(
			FI_REHABILITATION,
		);
		expect(fiLocationKind(["Katriinan sairaalan röntgen"], [doctor])).toBe(FI_LABORATORY);
		// Either name of a bilingual location.
		expect(fiLocationKind(["Palvelupiste", "Tandvården i Närpes"], [doctor])).toBe(FI_DENTAL);
	});

	it("falls back on the classes of the health services, never on primary care alone", () => {
		expect(fiLocationKind(["Haavakeskus"], [service("P5", "P5.6")])).toBe(FI_HOSPITAL);
		expect(fiLocationKind(["Saimaanraitti"], [service("P5.7", "P5.17")])).toBe(FI_MENTAL_HEALTH);
		expect(fiLocationKind(["Palvelupiste X"], [service("P5.10")])).toBe(FI_DENTAL);
		expect(fiLocationKind(["Diabeteshoitaja, Esimerkkilä"], [doctor])).toBeNull();
	});

	it("lists no school, home care, housing, social service, office or Kela point", () => {
		for (const name of [
			"Karjalan koulun opiskeluhuolto, Mynämäki",
			"Skolhälsovård, Holm skola",
			"Himangan kotihoito",
			"Nivalan ryhmäkoti Kestintupa",
			"Kempeleen sosiaalipalvelujen toimipiste",
			"Asiakaspalvelupiste Satasairaala",
			"Kelan asiointipiste",
			"Hoitotarvikejakelu, Reisjärvi",
			"Työterveyshuolto Pohde, Haapavesi",
			"Kourulan päiväkoti",
		]) {
			expect(fiLocationKind([name], [doctor, service("P5.6"), service("P5.7")]), name).toBeNull();
		}
		// No health service at all: a library, whatever its name.
		expect(fiLocationKind(["Esimerkkilän terveysasema"], [service("P20")])).toBeNull();
		expect(fiLocationKind(["Esimerkkilän terveysasema"], [])).toBeNull();
		// Food safety is not care.
		expect(fiLocationKind(["Ympäristöterveys"], [service("P5.21")])).toBeNull();
		// A university's school is a school; a university hospital is a hospital.
		expect(
			fiLocationKind(["Helsingin Yliopiston Viikin normaalikoulu"], [service("P5.6")]),
		).toBeNull();
		expect(fiLocationKind(["Kuopion yliopistollinen sairaala"], [service("P5.6")])).toBe(
			FI_HOSPITAL,
		);
		expect(fiLocationKind(["Oulun yliopistollinen sairaala (OYS)"], [doctor])).toBe(FI_HOSPITAL);
	});

	it("files a sampling point as a laboratory, whatever its case", () => {
		expect(fiLocationKind(["Myrskylän näytteenoton lähipalvelu"], [service("P5.6")])).toBe(
			FI_LABORATORY,
		);
		expect(fiLocationKind(["Näytteenotto, Esimerkkilä"], [service("P5.6")])).toBe(FI_LABORATORY);
	});

	// The audit of 1 December 2026 (#277): real names and services of the catalogue.
	describe("the kinds the audit found wrong (#277)", () => {
		const childWelfare: FiService = {
			classes: ["P3.6", "P3", "P3.8", "P5.5"],
			name: "Lastensuojelu",
		};
		const studentHealth: FiService = {
			classes: ["P5", "P5.1", "P5.9"],
			name: "Opiskeluterveydenhuolto",
		};
		const contraception: FiService = { classes: ["P5", "P5.2", "P5.1"], name: "Raskauden ehkäisy" };

		it("lists no child welfare unit, though Helsinki files it under emergency care", () => {
			for (const name of [
				// 8961c425-c25b-4e11-ae23-88d0fa27ddcc, filed as päivystys.
				"Auroranmäen erityisen huolenpidon yksikkö Nova",
				"Naulakallion lastenkoti",
				"Naulakallion lastenkoti osasto Leppälä",
				"Naulakallion lastenkodin päihdeosasto 1",
				// Reception units: a practice by name, child welfare by service.
				"Nuorten vastaanotto Pukinmäki",
				"Perhevastaanotto",
			]) {
				expect(fiLocationKind([name], [childWelfare]), name).toBeNull();
			}
			// Child welfare is no health service, so a children's home is none by its services too.
			expect(fiLocationKind(["Toivo 2"], [childWelfare])).toBeNull();
			expect(isFiHealthService(childWelfare)).toBe(false);
			expect(isFiHealthService(doctor)).toBe(true);
		});

		it("lists no student health care", () => {
			// c74890e2-1ff0-4c5e-bf70-b3b1d47118b3, filed as a health station in Kuusamo.
			expect(
				fiLocationKind(
					["KAOn Kuusamon-toimipaikan opiskeluterveydenhoitajan vastaanotto"],
					[contraception, studentHealth],
				),
			).toBeNull();
			// A college's health room that does not say "student".
			expect(
				fiLocationKind(
					["OSAOn Taivalkosken-toimipisteen terveydenhoitajan vastaanotto"],
					[studentHealth],
				),
			).toBeNull();
			// A health centre that also gives school health care stays one.
			expect(
				fiLocationKind(["Kestilän terveydenhuollon palvelut"], [contraception, studentHealth]),
			).toBe(FI_CHILD_HEALTH);
			expect(fiLocationKind(["Haapajärven terveysasema"], [doctor, studentHealth])).toBe(
				FI_HEALTH_CENTRE,
			);
		});

		it("files a specialist's clinic as a hospital's, not a health station", () => {
			// HUS's clinics in /fi/terveysasemat/helsinki.
			expect(fiLocationKind(["Kardiologian vastaanotto, Postitalo"], [doctor])).toBe(FI_HOSPITAL);
			expect(fiLocationKind(["Neurologian vastaanotto, Nordenskiöldinkatu"], [doctor])).toBe(
				FI_HOSPITAL,
			);
			expect(fiLocationKind(["Silmätautien verkkokalvovastaanotto, Ruskeasuo"], [doctor])).toBe(
				FI_HOSPITAL,
			);
			expect(fiLocationKind(["Sydäntutkimukset ja erikoislääkärin vastaanotto"], [doctor])).toBe(
				FI_HOSPITAL,
			);
			// A name that says no specialty: its organiser, HUS, gives specialised care only.
			expect(
				fiLocationKind(["Aivovammavastaanotto, Paciuksenkatu"], [doctor], {
					specialisedCare: true,
				}),
			).toBe(FI_HOSPITAL);
			expect(fiLocationKind(["Aivovammavastaanotto, Paciuksenkatu"], [doctor])).toBe(
				FI_HEALTH_CENTRE,
			);
			// A psychosis or mood disorder clinic is mental health care.
			expect(
				fiLocationKind(["Psykoosivastaanotto, Leppävaara"], [doctor], { specialisedCare: true }),
			).toBe(FI_MENTAL_HEALTH);
			expect(fiLocationKind(["Mielialahäiriövastaanotto, Porvoo"], [doctor])).toBe(
				FI_MENTAL_HEALTH,
			);
			// A county's primary care practices stay health centres; a named one too at HUS.
			expect(fiLocationKind(["Hatanpään kiirevastaanotto, Tampere"], [doctor])).toBe(
				FI_HEALTH_CENTRE,
			);
			expect(fiLocationKind(["Diabeteshoitajan vastaanotto, Somero"], [doctor])).toBe(
				FI_HEALTH_CENTRE,
			);
			expect(
				fiLocationKind(["Esimerkkilän terveysasema"], [doctor], { specialisedCare: true }),
			).toBe(FI_HEALTH_CENTRE);
		});

		it("files a family centre's therapy as rehabilitation", () => {
			expect(fiLocationKind(["Kallion perhekeskuksen fysioterapia"], [doctor])).toBe(
				FI_REHABILITATION,
			);
			expect(fiLocationKind(["Lasten puheterapia, Perhekeskus Suvituuli"], [doctor])).toBe(
				FI_REHABILITATION,
			);
			expect(fiLocationKind(["Kallion perhekeskus"], [doctor])).toBe(FI_CHILD_HEALTH);
			expect(fiLocationKind(["Muuramen perhekeskus"], [doctor])).toBe(FI_CHILD_HEALTH);
		});

		it("lists no social welfare office", () => {
			expect(fiLocationKind(["Kemin sosiaalitoimisto"], [doctor, service("P5.13")])).toBeNull();
			expect(fiLocationKind(["Sosiaalitoimisto, Aura"], [service("P5.7")])).toBeNull();
		});
	});

	it("keeps the 21 wellbeing services counties and Helsinki by business id (#277)", () => {
		// Keski-Suomi, which the catalogue types as an association.
		expect(isFiPublicOrganiser({ type: "Organization", businessCode: "3221318-2" })).toBe(true);
		expect(isFiPublicOrganiser({ type: "Organization", businessCode: "0000001-9" })).toBe(false);
		expect(isFiPublicOrganiser({ type: "Organization" })).toBe(false);
		expect(isFiPublicOrganiser({ type: "RegionalOrganization", businessCode: null })).toBe(true);
		expect(isFiPublicOrganiser({ type: null })).toBe(false);
		const ids = Object.keys(FI_ORGANISER_BUSINESS_IDS);
		expect(ids).toHaveLength(22);
		const counties = Object.values(FI_ORGANISER_BUSINESS_IDS).filter((name) =>
			name.endsWith("hyvinvointialue"),
		);
		expect(counties).toHaveLength(21);
		// Every one a valid business id (Y-tunnus): seven digits, a hyphen, a check digit.
		const weights = [7, 9, 10, 5, 8, 4, 2];
		for (const id of ids) {
			expect(id).toMatch(/^\d{7}-\d$/);
			const sum = [...id.slice(0, 7)].reduce(
				(total, digit, index) => total + Number(digit) * (weights[index] ?? 0),
				0,
			);
			const remainder = sum % 11;
			expect(remainder, id).not.toBe(1);
			expect(Number(id.at(-1)), id).toBe(remainder === 0 ? 0 : 11 - remainder);
		}
		// HUS gives specialised care only.
		expect(isFiSpecialisedCareOrganiser({ businessCode: "1567535-0" })).toBe(true);
		expect(isFiSpecialisedCareOrganiser({ businessCode: "3221318-2" })).toBe(false);
		expect(isFiSpecialisedCareOrganiser({})).toBe(false);
	});

	it("lists the locations of public organisers only", () => {
		for (const type of ["Region", "Municipality", "RegionalOrganization", "State", "SotePublic"]) {
			expect(FI_PUBLIC_ORGANIZATION_TYPES.has(type)).toBe(true);
		}
		for (const type of ["Company", "Organization", "SotePrivate"]) {
			expect(FI_PUBLIC_ORGANIZATION_TYPES.has(type)).toBe(false);
		}
	});

	it("lists every kind under its own listing", () => {
		expect(fiListingSlugFor(FI_HOSPITAL, null)).toBe("sairaalat");
		expect(fiListingSlugFor(FI_HEALTH_CENTRE)).toBe("terveysasemat");
		expect(fiListingSlugFor(FI_DENTAL)).toBe("hammashoitolat");
		expect(fiListingSlugFor(FI_LABORATORY, "P5.4")).toBe("laboratoriot-ja-kuvantaminen");
		expect(fiListingSlugFor("XX")).toBeNull();
	});

	it("never shares a listing or kind slug with another market", () => {
		const others = new Set([
			...allListingSlugs(),
			...allAtListingSlugs(),
			...allGbListingSlugs(),
			...allCzListingSlugs(),
			...allEsTaxonomySlugs(),
			...allItListingSlugs(),
			...allDeTaxonomySlugs(),
			...allChListingSlugs(),
			...allEeTaxonomySlugs(),
			...allPlListingSlugs(),
		]);
		expect([...allFiTaxonomySlugs()].filter((slug) => others.has(slug))).toEqual([]);
		for (const slug of allFiListingSlugs()) {
			expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
			expect(isFiListingSlug(slug)).toBe(true);
		}
		for (const segment of FI_RESERVED_SEGMENTS) expect(isFiListingSlug(segment)).toBe(false);
		// A kind is named in the singular, never as a listing.
		for (const slug of Object.values(FI_KIND_SLUGS)) expect(isFiListingSlug(slug)).toBe(false);
		expect(fiProfessionOfListingSlug("neuvolat")).toBe(FI_CHILD_HEALTH);
		expect(fiProfessionOfListingSlug("kardiologia")).toBeUndefined();
		expect(fiKindSlugOf(FI_DENTAL)).toBe("hammashoitola");
		expect(fiKindSlugOf(FI_EMERGENCY)).toBe("paivystyspiste");
		expect(fiKindSlugOf(null)).toBeNull();
		expect(Object.keys(FI_KIND_SLUGS).sort()).toEqual(Object.keys(FI_PROFESSIONS).sort());
	});
});

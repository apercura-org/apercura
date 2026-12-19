import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseBookingPreselection } from "~/components/booking/preselection";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { bookingOptions, bookingSlots } from "~/server/booking/public";
import type { BookingRuntime } from "~/server/booking/runtime";
import { type DutyEntry, getDutyEntries } from "~/server/queries/duty";
import { type EstablishmentPage, getEstablishment } from "~/server/queries/establishment";
import { getLandingPage } from "~/server/queries/landing";
import { resolvePlace } from "~/server/queries/places";
import {
	getMergedPractitionerSlug,
	getPractitionerPage,
	type PractitionerPage,
} from "~/server/queries/practitioner";
import { getPractitionerSchedule, readResultSchedules } from "~/server/queries/schedule";
import type { PlaceSuggestion } from "~/server/queries/search";
import type { PractitionerPayload, ProfilePayload, SitePayload } from "~/server/queries/types";
import { searchOutcome } from "~/server/search-outcome";
import { placesOfQuery, searchRedirect } from "~/server/search-redirect";
import type { McpContext } from "./context";
import { createMcpEndpoint, MCP_MAX_BODY_BYTES } from "./handler";
import { MCP_LIMITS, runTool, ToolFailure } from "./result";
import { listAppointmentSlots } from "./tools/appointment-slots";
import { getPage } from "./tools/get-page";
import { findOnDutyPharmacy } from "./tools/on-duty";
import { searchCare } from "./tools/search-care";

/*
 * The MCP server's tools and HTTP endpoint, on synthetic pages: the queries the website's pages
 * read are replaced by fixtures, so what is checked is what the tools let through (a withheld or
 * unindexed page, a phone its owner hid) and the shape of their answers.
 */

vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));
vi.mock("~/server/queries/practitioner", () => ({
	getPractitionerPage: vi.fn(),
	getMergedPractitionerSlug: vi.fn(async () => null),
}));
vi.mock("~/server/queries/schedule", () => ({
	getPractitionerSchedule: vi.fn(async () => null),
	readResultSchedules: vi.fn(async () => ({})),
}));
vi.mock("~/server/queries/establishment", () => ({ getEstablishment: vi.fn() }));
vi.mock("~/components/practitioner/sources", async (original) => ({
	...(await original<typeof import("~/components/practitioner/sources")>()),
	pageSourcesOf: async () => ({
		sources: [],
		sourceDates: null,
		slovenianDates: {},
		croatianDates: {},
	}),
}));
vi.mock("~/lib/legal/checked", () => ({ sourcesCheckedAt: async () => "2026-12-14" }));
vi.mock("~/server/queries/duty", async (original) => ({
	...(await original<typeof import("~/server/queries/duty")>()),
	getDutyEntries: vi.fn(async () => ({ entries: [], fetchedAt: null })),
	getPharmacyDuty: vi.fn(async () => []),
}));
vi.mock("~/server/queries/landing", () => ({ getLandingPage: vi.fn(async () => null) }));
vi.mock("~/server/queries/places", () => ({ resolvePlace: vi.fn() }));
vi.mock("~/server/queries/search", async (original) => ({
	...(await original<typeof import("~/server/queries/search")>()),
	suggestPlaces: vi.fn(async () => []),
}));
vi.mock("~/server/booking/public", () => ({ bookingOptions: vi.fn(), bookingSlots: vi.fn() }));
vi.mock("~/server/search-redirect", async (original) => ({
	...(await original<typeof import("~/server/search-redirect")>()),
	searchRedirect: vi.fn(async () => null),
	placesOfQuery: vi.fn(async () => ({ places: [], where: "" })),
}));
vi.mock("~/server/search-outcome", () => ({ searchOutcome: vi.fn() }));

/** 18:00 in Nicosia on Monday 14 December 2026, the e2e duty clock. */
const NOW = Date.parse("2026-12-14T16:00:00Z");
const SLUG = "anne-essaiaa-19999991003";
const URL_FR = `https://apercura.org/fr/praticien/${SLUG}`;
const CALENDAR = "c14945b6-610a-43a0-b85e-ac411c3d750a";
const TYPE = "87e5bfdf-3395-4ee9-b98b-54c3890dbc42";

function site(overrides: Partial<SitePayload> = {}): SitePayload {
	return {
		id: 1,
		kind: "office",
		name: "Cabinet Fictif Aa",
		addressLine: "1 Rue du Jeu d'Essai",
		addressComplement: null,
		postcode: "75001",
		placeId: 10,
		placeName: "Paris",
		placeSlug: "paris",
		departmentCode: "75",
		latitude: null,
		longitude: null,
		geoPrecision: null,
		phone: "+33199020000",
		phoneKind: "direct",
		finessEt: null,
		establishmentName: null,
		establishmentSlug: null,
		...overrides,
	} as SitePayload;
}

function profile(overrides: Partial<ProfilePayload> = {}): ProfilePayload {
	return {
		photoKey: null,
		headline: "Médecine générale",
		bio: null,
		languages: ["fr", "en"],
		billingSector: null,
		optam: null,
		carteVitale: null,
		fees: null,
		paymentMethods: [],
		accessibility: null,
		website: null,
		showPhone: true,
		expertises: [],
		...overrides,
	};
}

function practitionerPage(
	overrides: Partial<PractitionerPage> = {},
	payload: Partial<PractitionerPayload> = {},
): PractitionerPage {
	return {
		practitionerId: 7,
		slug: SLUG,
		indexable: true,
		updatedAt: "2026-12-14",
		payload: {
			id: 7,
			country: "FR",
			idScheme: "RPPS",
			nationalId: "19999991003",
			slug: SLUG,
			civilityCode: "MME",
			titleCode: "DR",
			firstName: "Anne",
			lastName: "Essaiaa",
			professionCode: "10",
			primarySpecialtyCode: null,
			listingSlug: "medecin-generaliste",
			primaryPlaceId: 10,
			claimStatus: "unclaimed",
			qualifications: [],
			activities: [
				{
					id: 1,
					practiceKind: "office",
					modeCode: "L",
					roleCode: null,
					sectorCode: null,
					isPrimary: true,
					site: site(),
				},
			],
			ameli: null,
			profile: null,
			...payload,
		},
		commune: null,
		department: null,
		listings: { country: false, department: false, commune: false },
		neighbours: [],
		otherPlaces: [],
		booking: { open: false, nextFreeAt: null, timeZone: null },
		pointSources: [],
		...overrides,
	};
}

function context(overrides: Partial<McpContext> = {}): McpContext {
	return {
		now: () => NOW,
		dutyNow: () => NOW,
		rateLimit: async () => true,
		clientKey: (scope) => `${scope}:test`,
		booking: () => ({}) as BookingRuntime,
		...overrides,
	};
}

/** A tool's answer as the assistant reads it. */
function data(result: { structuredContent?: unknown }) {
	return result.structuredContent as Record<string, unknown>;
}

const errorCode = (result: { structuredContent?: unknown }) =>
	(data(result).error as { code: string } | undefined)?.code;

/** Runs a tool as the server does: errors become results. */
const run = (tool: () => Promise<Awaited<ReturnType<typeof getPage>>>) =>
	runTool(context(), "test", tool);

beforeEach(() => {
	vi.mocked(getPractitionerPage).mockReset();
	vi.mocked(getMergedPractitionerSlug).mockResolvedValue(null);
	vi.mocked(bookingOptions).mockReset();
	vi.mocked(bookingSlots).mockReset();
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("get_page", () => {
	it("gives the page's facts, its canonical URL, its market and its sources", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage());
		const answer = data(await run(() => getPage({ url: URL_FR, language: "en" })));
		expect(answer).toMatchObject({
			kind: "practitioner",
			market: "FR",
			url: `http://localhost:3000/fr-en/practitioner/${SLUG}`,
			name: "Dr Anne Essaiaa",
			identifier: { label: "RPPS", value: "19999991003" },
			booking: { online: false, phone: { e164: "+33199020000" } },
			sourcesCheckedAt: "2026-12-14",
		});
		const places = answer.places as { phone: { e164: string } | null }[];
		expect(places[0]?.phone?.e164).toBe("+33199020000");
		expect((answer.sources as string[]).length).toBeGreaterThan(0);
	});

	it("never gives a phone its owner hid from the page", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(
			practitionerPage({}, { profile: profile({ showPhone: false }) }),
		);
		const answer = data(await run(() => getPage({ url: URL_FR })));
		const places = answer.places as { phone: unknown }[];
		expect(places[0]?.phone).toBeNull();
		expect(answer.booking).toMatchObject({ online: false, phone: null });
		expect(JSON.stringify(answer)).not.toContain("+33199020000");
		// The owner's own facts the page prints are given.
		expect(answer.languages).toEqual(["fr", "en"]);
	});

	it("gives the hours, absences and new patients its owner states, as the page prints them", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage({}, { profile: profile() }));
		const bare = data(await run(() => getPage({ url: URL_FR })));
		expect(bare).toMatchObject({
			places: [{ openingHours: null, newPatients: null }],
			absences: [],
		});

		vi.mocked(getPractitionerSchedule).mockResolvedValueOnce({
			practitionerId: 7,
			hours: [
				{
					siteId: 1,
					week: { 1: [{ start: "09:00", end: "12:30" }] },
					byAppointmentOnly: true,
					closesOnHolidays: true,
					note: null,
					days: [
						{
							date: "2026-12-21",
							weekday: 1,
							status: "open",
							ranges: [{ start: "09:00", end: "12:30" }],
							holiday: null,
							note: null,
							locum: { name: "Dr Remplaçante", slug: "remplacante-1", student: null },
						},
						{
							date: "2026-12-25",
							weekday: 5,
							status: "holiday",
							ranges: [],
							holiday: "christmas",
							note: null,
							locum: null,
						},
					],
				},
			],
			newPatients: [{ siteId: 1, status: "open", asFamilyDoctor: false, statedOn: "2026-12-01" }],
			absences: [
				{
					id: 3,
					siteId: null,
					startsOn: "2026-12-21",
					endsOn: "2026-12-31",
					note: "Congés",
					phase: "announced",
					replacement: null,
				},
			],
			awayUntil: null,
			changesWithDay: true,
			newPatientsUntil: Date.parse("2027-03-01T08:00:00Z"),
			daysUntil: Date.parse("2026-12-21T23:00:00Z"),
		});
		const answer = data(await run(() => getPage({ url: URL_FR })));
		expect((answer.places as { openingHours: unknown }[])[0]?.openingHours).toMatchObject({
			byAppointmentOnly: true,
			nextDays: [
				{
					date: "2026-12-21",
					status: "open",
					publicHoliday: null,
					locum: {
						name: "Dr Remplaçante",
						url: expect.stringMatching(/\/praticien\/remplacante-1$/),
					},
				},
				{ date: "2026-12-25", status: "holiday", publicHoliday: "christmas", ranges: [] },
			],
		});
		expect(JSON.stringify(answer.places)).toContain("12:30");
		expect((answer.places as { newPatients: unknown }[])[0]?.newPatients).toEqual({
			status: "open",
			asFamilyDoctor: false,
			statedOn: "2026-12-01",
		});
		expect(answer.absences).toEqual([
			{
				place: null,
				startsOn: "2026-12-21",
				endsOn: "2026-12-31",
				underWay: false,
				note: "Congés",
			},
		]);
	});

	it("answers NOT_FOUND for a page withheld while a removal request is checked", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage({}, { withheld: true }));
		const result = await run(() => getPage({ url: URL_FR }));
		expect(result.isError).toBe(true);
		expect(errorCode(result)).toBe("NOT_FOUND");
		expect(JSON.stringify(result)).not.toContain("Essaiaa");
	});

	it("answers NOT_FOUND for an unknown or removed page, and a page with nothing public", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(null);
		expect(errorCode(await run(() => getPage({ url: URL_FR })))).toBe("NOT_FOUND");
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage({}, { activities: [] }));
		expect(errorCode(await run(() => getPage({ url: URL_FR })))).toBe("NOT_FOUND");
	});

	it("does not give out a page the website does not index", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage({ indexable: false }));
		const result = await run(() => getPage({ url: URL_FR }));
		expect(errorCode(result)).toBe("NOT_AVAILABLE");
		expect(JSON.stringify(result)).not.toContain("Essaiaa");
	});

	it("follows a page merged into another, as the website's redirect does", async () => {
		const merged = "anne-essaiaa-19999991011";
		vi.mocked(getPractitionerPage)
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce(practitionerPage({ slug: merged }));
		vi.mocked(getMergedPractitionerSlug).mockResolvedValue(merged);
		const answer = data(await run(() => getPage({ url: URL_FR })));
		expect(answer.url).toBe(`http://localhost:3000/fr/praticien/${merged}`);
	});

	it("reads a page by its market and slug, and refuses any other address", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage());
		expect(data(await run(() => getPage({ market: "FR", slug: SLUG }))).name).toBe(
			"Dr Anne Essaiaa",
		);
		const refused = await run(() => getPage({ url: "https://example.org/fr/praticien/x" }));
		expect(errorCode(refused)).toBe("INVALID_INPUT");
		expect(errorCode(await run(() => getPage({})))).toBe("INVALID_INPUT");
	});

	it("lists only an establishment's practitioners whose page is indexed", async () => {
		const establishment = (indexable: boolean): EstablishmentPage => ({
			siteId: 3,
			slug: "pharmacie-chrysalide-de-lyon-699999101",
			name: "Pharmacie Chrysalide de Lyon",
			kind: "pharmacy",
			finessEt: "699999101",
			addressLine: "7 Cours Fictif",
			addressComplement: null,
			postcode: "69003",
			placeName: "Lyon",
			latitude: null,
			longitude: null,
			geoPrecision: null,
			phone: "+33478000000",
			phoneSource: "registry",
			commune: null,
			department: null,
			establishment: null,
			structure: null,
			practitioners: [
				{
					id: 1,
					slug: "jean-public-19999990010",
					titleCode: null,
					civilityCode: "M",
					firstName: "Jean",
					lastName: "Public",
					listingSlug: "pharmacien",
					indexable,
				},
				{
					id: 2,
					slug: "marie-cachee-19999990028",
					titleCode: null,
					civilityCode: "MME",
					firstName: "Marie",
					lastName: "Cachee",
					listingSlug: "pharmacien",
					indexable: false,
				},
			],
			updatedAt: "2026-12-14",
		});
		const url = "https://apercura.org/fr/etablissement/pharmacie-chrysalide-de-lyon-699999101";
		vi.mocked(getEstablishment).mockResolvedValue({ kind: "found", page: establishment(true) });
		const answer = data(await run(() => getPage({ url })));
		expect(answer).toMatchObject({ kind: "establishment", practitionerCount: 1 });
		expect(JSON.stringify(answer)).not.toContain("Cachee");
		vi.mocked(getEstablishment).mockResolvedValue({ kind: "found", page: establishment(false) });
		expect(errorCode(await run(() => getPage({ url })))).toBe("NOT_AVAILABLE");
	});
});

describe("list_appointment_slots", () => {
	const options = {
		calendars: [
			{
				id: CALENDAR,
				practitionerId: 7,
				siteId: 1,
				timeZone: "Europe/Paris",
				requirePhone: true,
				askFirstVisit: false,
				acceptsNewPatients: true,
				manualValidation: false,
				waitlist: false,
				smsReminderHours: null,
				replacements: [],
				publicInstructions: null,
				siteName: "Cabinet Fictif Aa",
				addressLine: "1 Rue du Jeu d'Essai",
				postcode: "75001",
				communeLabel: "Paris",
				types: [
					{
						id: TYPE,
						name: "Consultation",
						durationMin: 15,
						audience: "all",
						location: "site" as const,
						video: true,
						serviceArea: [],
					},
				],
			},
		],
	};

	it("never reads the agenda of a page the website does not show", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(
			practitionerPage(
				{ booking: { open: true, nextFreeAt: null, timeZone: "Europe/Paris" } },
				{ withheld: true },
			),
		);
		const result = await runTool(context(), "test", () =>
			listAppointmentSlots(context(), { url: URL_FR }),
		);
		expect(errorCode(result)).toBe("NOT_FOUND");
		expect(bookingOptions).not.toHaveBeenCalled();
	});

	it("says so without online booking, with the phone the page shows", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage());
		const answer = data(
			await runTool(context(), "test", () => listAppointmentSlots(context(), { url: URL_FR })),
		);
		expect(answer).toMatchObject({ online: false, phone: { e164: "+33199020000" } });
		expect(bookingOptions).not.toHaveBeenCalled();
		vi.mocked(getPractitionerPage).mockResolvedValue(
			practitionerPage({}, { profile: profile({ showPhone: false }) }),
		);
		const hidden = data(
			await runTool(context(), "test", () => listAppointmentSlots(context(), { url: URL_FR })),
		);
		expect(hidden).toMatchObject({ online: false, phone: null });
	});

	it("lists the free times, each with a link that preselects it on the website", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(
			practitionerPage({ booking: { open: true, nextFreeAt: null, timeZone: "Europe/Paris" } }),
		);
		vi.mocked(bookingOptions).mockResolvedValue(options);
		const start = new Date("2026-12-15T08:30:00.000Z");
		vi.mocked(bookingSlots).mockResolvedValue({
			timeZone: "Europe/Paris",
			slots: [start],
			taken: [new Date("2026-12-15T08:15:00.000Z")],
		});
		const answer = data(
			await runTool(context(), "test", () =>
				listAppointmentSlots(context(), { url: URL_FR, days: 3, from: "2026-12-15" }),
			),
		);
		expect(bookingSlots).toHaveBeenCalledWith(expect.anything(), {
			calendarId: CALENDAR,
			typeId: TYPE,
			fromDate: "2026-12-15",
			days: 3,
			patient: undefined,
		});
		const [calendar] = answer.calendars as {
			appointmentTypes: {
				durationMinutes: number;
				byVideo: boolean;
				availability: { slots: { startsAt: string; localTime: string; bookingUrl: string }[] };
			}[];
		}[];
		const type = calendar?.appointmentTypes[0];
		expect(type?.durationMinutes).toBe(15);
		expect(type?.byVideo).toBe(true);
		const slot = type?.availability.slots[0];
		expect(slot).toMatchObject({ startsAt: start.toISOString(), localTime: "09:30" });
		const link = new URL(slot?.bookingUrl ?? "");
		expect(link.pathname).toBe(`/fr/praticien/${SLUG}`);
		expect(parseBookingPreselection(link.search)).toEqual({
			calendarId: CALENDAR,
			typeId: TYPE,
			slotMs: start.getTime(),
		});
		// Only free times: a taken one is never given, nor who holds it.
		expect(JSON.stringify(answer)).not.toContain("08:15:00");
		expect(answer.howToBook).toMatch(/cannot book/);
	});
});

describe("find_on_duty_pharmacy", () => {
	const lyon: PlaceSuggestion = {
		id: 101,
		kind: "commune",
		code: "69123",
		name: "Lyon",
		slug: "lyon",
		departmentCode: "69",
		departmentName: "Rhône",
		departmentSlug: "69-rhone",
		regionCode: "84",
		population: 500_000,
		alias: null,
	};
	const department = {
		id: 69,
		kind: "department" as const,
		code: "69",
		name: "Rhône",
		slug: "69-rhone",
		departmentCode: "69",
		regionCode: "84",
	};
	const commune = {
		...department,
		id: 101,
		kind: "commune" as const,
		code: "69123",
		name: "Lyon",
		slug: "lyon",
	};

	it("without a rota, gives who to ask, never a pharmacy on duty", async () => {
		vi.mocked(placesOfQuery).mockResolvedValue({ places: [lyon], where: "Lyon" });
		vi.mocked(resolvePlace).mockResolvedValue({
			kind: "found",
			department,
			place: commune,
			isCity: true,
		});
		const answer = data(
			await runTool(context(), "test", () =>
				findOnDutyPharmacy(context(), { market: "FR", place: "Lyon", language: "en" }),
			),
		);
		expect(answer.kind).toBe("official_channels");
		expect(answer).not.toHaveProperty("rota");
		expect(answer.notice).toMatch(/^Call the pharmacy before you go/);
		expect(answer.notice).toContain("112");
		expect(answer.noRota).toContain("Lyon");
		expect((answer.officialChannels as unknown[]).length).toBeGreaterThan(0);
		expect(getDutyEntries).not.toHaveBeenCalled();
	});

	it("with a rota, gives the pharmacies on duty now, with their hours and the rota's source", async () => {
		const nicosia = {
			id: 5,
			kind: "commune" as const,
			code: "1000",
			name: "Λευκωσία",
			slug: "lefkosia",
			departmentCode: "1",
		};
		vi.mocked(placesOfQuery).mockResolvedValue({
			places: [
				{
					...nicosia,
					departmentName: "Επαρχία Λευκωσίας",
					departmentSlug: "eparchia-lefkosias",
					regionCode: null,
					population: null,
					alias: null,
				},
			],
			where: "Lefkosia",
		});
		vi.mocked(resolvePlace).mockResolvedValue({
			kind: "found",
			department: { ...nicosia, id: 1, kind: "department", code: "1", slug: "eparchia-lefkosias" },
			place: nicosia,
			isCity: false,
		});
		const entry: DutyEntry = {
			id: 1,
			startsAt: Date.parse("2026-12-14T11:30:00Z"),
			endsAt: Date.parse("2026-12-14T20:00:00Z"),
			kind: "day" as DutyEntry["kind"],
			source: "cy-diimereyonta",
			sourceKey: "F208",
			name: "Φαρμακείο, Οδός Υποδείγματος 107, Λευκωσία",
			address: "Οδός Υποδείγματος 107, Λευκωσία",
			addressFromRota: true,
			phone: "+35722002007",
			place: nicosia,
			department: null,
			page: null,
		};
		vi.mocked(getDutyEntries).mockResolvedValue({
			entries: [entry],
			fetchedAt: "2026-12-14T12:00:00.000Z",
		});
		const answer = data(
			await runTool(context(), "test", () =>
				findOnDutyPharmacy(context(), { market: "CY", place: "Lefkosia", language: "en" }),
			),
		);
		expect(answer.kind).toBe("rota");
		const rota = answer.rota as {
			onDutyNow: { opens: string; closes: string; phone: { e164: string } }[];
			sources: { url: string }[];
		};
		expect(rota.onDutyNow).toHaveLength(1);
		expect(rota.onDutyNow[0]).toMatchObject({
			opens: "13:30",
			closes: "22:00",
			phone: { e164: "+35722002007" },
		});
		expect(rota.sources[0]?.url).toMatch(/^https:\/\/www\.data\.gov\.cy\//);
		expect(answer.notice).toContain("112 or 199");
	});

	it("asks which place when several bear the name", async () => {
		vi.mocked(placesOfQuery).mockResolvedValue({
			places: [lyon, { ...lyon, id: 102, departmentCode: "01", departmentName: "Ain" }],
			where: "Lyon",
		});
		const result = await runTool(context(), "test", () =>
			findOnDutyPharmacy(context(), { market: "FR", place: "Lyon" }),
		);
		expect(errorCode(result)).toBe("NOT_FOUND");
		expect((data(result).candidates as { placeId: number }[]).map((c) => c.placeId)).toEqual([
			101, 102,
		]);
	});

	it("refuses a moment outside the days a rota shows", async () => {
		const result = await runTool(context(), "test", () =>
			findOnDutyPharmacy(context(), { market: "CY", at: "2027-03-01T10:00:00Z" }),
		);
		expect(errorCode(result)).toBe("INVALID_INPUT");
	});
});

describe("search_care", () => {
	it("gives the listing the website opens, with its count, and the practitioners without phones", async () => {
		vi.mocked(searchRedirect).mockResolvedValue({
			href: {
				pathname: "/[specialite]/[dept]/[[...rest]]",
				params: { specialite: "medecin-generaliste", dept: "75-paris", rest: undefined },
			},
			locale: "fr",
		});
		vi.mocked(resolvePlace).mockResolvedValue({
			kind: "found",
			department: {
				id: 75,
				kind: "department",
				code: "75",
				name: "Paris",
				slug: "75-paris",
				departmentCode: "75",
			},
			place: null,
			isCity: false,
		});
		vi.mocked(getLandingPage).mockResolvedValue({
			landing: { practitionerCount: 166 },
		} as Awaited<ReturnType<typeof getLandingPage>>);
		vi.mocked(searchOutcome).mockResolvedValue({
			kind: "results",
			hasNext: false,
			establishments: [],
			placeName: "Paris",
			newPatients: { on: false, stated: 1 },
			results: [
				{
					id: 7,
					slug: SLUG,
					titleCode: "DR",
					civilityCode: "MME",
					firstName: "Anne",
					lastName: "Essaiaa",
					listingSlug: "medecin-generaliste",
					placeName: "Paris",
					practiceKind: "office",
					inPlace: true,
					siteId: 1,
					siteName: "Cabinet Fictif Aa",
					phone: "+33199020000",
					phoneKind: "direct",
					establishmentSlug: null,
					addressLine: "1 Rue du Jeu d'Essai",
					postcode: "75001",
					lat: null,
					lon: null,
					distance: null,
					nextFreeAt: new Date("2026-12-15T08:30:00Z"),
					bookingTimeZone: "Europe/Paris",
					acceptsNewPatients: null,
				},
			],
		});
		vi.mocked(readResultSchedules).mockResolvedValueOnce({
			7: {
				awayUntil: null,
				newPatients: [
					{ siteId: 2, status: "closed", asFamilyDoctor: null, statedOn: "2026-12-02" },
					{ siteId: 1, status: "waiting_list", asFamilyDoctor: null, statedOn: "2026-12-01" },
				],
			},
		});
		const answer = data(
			await runTool(context(), "test", () =>
				searchCare({ query: "médecin généraliste", place: "Paris" }),
			),
		);
		expect(answer.page).toMatchObject({
			kind: "listing",
			url: "http://localhost:3000/fr/medecin-generaliste/75-paris",
			count: 166,
		});
		const [first] = answer.practitioners as Record<string, unknown>[];
		expect(first).toMatchObject({
			name: "Dr Anne Essaiaa",
			url: `http://localhost:3000/fr/praticien/${SLUG}`,
			onlineBooking: true,
			// Of the place given, never of another.
			newPatients: { status: "waiting_list", asFamilyDoctor: null, statedOn: "2026-12-01" },
		});
		expect(answer).toMatchObject({ onlyNewPatients: false, newPatientsStated: 1 });
		expect(JSON.stringify(answer)).not.toContain("+33199020000");
		expect(answer.attribution).toMatchObject({ dataPage: "http://localhost:3000/fr/donnees" });
	});

	it("keeps the filter on new patients in the market the search moves to, and in its URL", async () => {
		vi.mocked(searchRedirect).mockResolvedValue({
			href: { pathname: "/recherche", query: { quoi: "zobozdravnik", ou: "Bled", nouveaux: "1" } },
			locale: "sl-SI",
		});
		vi.mocked(searchOutcome).mockResolvedValue({
			kind: "results",
			hasNext: false,
			establishments: [],
			placeName: "Bled",
			newPatients: { on: true, stated: null },
			results: [],
		});
		const answer = data(
			await runTool(context(), "test", () =>
				searchCare({ query: "dentist", place: "Bled", new_patients: true }),
			),
		);
		expect(vi.mocked(searchRedirect).mock.lastCall?.[0]).toMatchObject({ newPatients: true });
		expect(vi.mocked(searchOutcome).mock.lastCall?.[0]).toMatchObject({
			where: "Bled",
			newPatients: true,
		});
		expect(answer).toMatchObject({ onlyNewPatients: true, newPatientsStated: null });
		expect(answer.searchUrl).toContain("nouveaux=1");
	});
});

describe("a tool call", () => {
	it("is refused past the client's limits, counted per minute and per hour", async () => {
		const keys: string[] = [];
		const limited = context({
			rateLimit: async (key, rule) => {
				keys.push(`${key}/${rule.windowSeconds}`);
				return rule.windowSeconds !== MCP_LIMITS.perHour.windowSeconds;
			},
		});
		const tool = vi.fn();
		const result = await runTool(limited, "get_page", tool);
		expect(errorCode(result)).toBe("RATE_LIMITED");
		expect(tool).not.toHaveBeenCalled();
		expect(keys).toEqual(["mcp:test/60", "mcp-hour:test/3600"]);
	});

	it("reports an unexpected failure without its message, and logs no argument", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const result = await runTool(context(), "get_page", async () => {
			throw new Error('relation "directory.secret" does not exist for jane@example.test');
		});
		expect(errorCode(result)).toBe("INTERNAL_ERROR");
		expect(JSON.stringify(result)).not.toContain("secret");
		expect(String(error.mock.calls[0]?.[0])).not.toContain("jane@example.test");
	});

	it("passes a tool's own failure on as it is", async () => {
		const result = await runTool(context(), "get_page", async () => {
			throw new ToolFailure("NOT_FOUND", "No page.");
		});
		expect(data(result)).toEqual({ error: { code: "NOT_FOUND", message: "No page." } });
	});
});

describe("the /mcp endpoint", () => {
	const endpoint = createMcpEndpoint(() => context());
	const fetchVia = (async (input: URL | RequestInfo, init?: RequestInit) =>
		endpoint(new Request(input instanceof Request ? input : String(input), init))) as typeof fetch;

	it("serves an MCP client: initialize, list the tools, call one", async () => {
		vi.mocked(getPractitionerPage).mockResolvedValue(practitionerPage());
		const client = new Client({ name: "test", version: "1.0.0" });
		await client.connect(
			new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
				fetch: fetchVia,
			}),
		);
		expect(client.getInstructions()).toMatch(/not medical advice/);
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name).sort()).toEqual([
			"find_on_duty_pharmacy",
			"get_page",
			"list_appointment_slots",
			"search_care",
		]);
		for (const tool of tools) {
			expect(tool.annotations?.readOnlyHint).toBe(true);
			expect(tool.annotations?.destructiveHint).toBe(false);
		}
		const result = await client.callTool({ name: "get_page", arguments: { url: URL_FR } });
		expect(result.isError ?? false).toBe(false);
		expect((result.structuredContent as { name: string }).name).toBe("Dr Anne Essaiaa");
		await client.close();
	});

	it("answers a 2025-era JSON-RPC client without a session", async () => {
		const post = (body: unknown) =>
			endpoint(
				new Request("http://localhost:3000/mcp", {
					method: "POST",
					headers: {
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
						"mcp-protocol-version": "2025-11-25",
						cookie: "session=abc",
					},
					body: JSON.stringify(body),
				}),
			);
		const read = async (response: Response) => {
			const text = await response.text();
			const line = text.trimStart().startsWith("{")
				? text
				: (text
						.split("\n")
						.find((entry) => entry.startsWith("data: "))
						?.slice(6) ?? "");
			return JSON.parse(line);
		};
		const init = await post({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-11-25",
				capabilities: {},
				clientInfo: { name: "curl", version: "1" },
			},
		});
		expect(init.status).toBe(200);
		expect(init.headers.get("mcp-session-id")).toBeNull();
		expect(init.headers.get("access-control-allow-origin")).toBe("*");
		expect((await read(init)).result.serverInfo.name).toBe("apercura");
		const list = await read(await post({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
		expect(list.result.tools).toHaveLength(4);
		const call = await read(
			await post({
				jsonrpc: "2.0",
				id: 3,
				method: "tools/call",
				params: { name: "list_appointment_slots", arguments: { url: URL_FR, days: 40 } },
			}),
		);
		// Arguments are checked against the tool's schema before it runs.
		expect(JSON.stringify(call)).toMatch(/days/);
		expect(getPractitionerPage).not.toHaveBeenCalled();
	});

	it("refuses a malformed Origin, answers preflights, and caps the body", async () => {
		const forbidden = await endpoint(
			new Request("http://localhost:3000/mcp", {
				method: "POST",
				headers: { origin: "null", "content-type": "application/json" },
				body: "{}",
			}),
		);
		expect(forbidden.status).toBe(403);
		const preflight = await endpoint(
			new Request("http://localhost:3000/mcp", {
				method: "OPTIONS",
				headers: { origin: "https://claude.ai", "access-control-request-method": "POST" },
			}),
		);
		expect(preflight.status).toBe(204);
		expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
		expect(preflight.headers.get("access-control-allow-credentials")).toBeNull();
		const large = await endpoint(
			new Request("http://localhost:3000/mcp", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: "x".repeat(MCP_MAX_BODY_BYTES + 1),
			}),
		);
		expect(large.status).toBe(413);
		expect((await endpoint(new Request("http://localhost:3000/mcp"))).status).toBe(405);
	});

	it("passes no cookie nor credential to the tools", async () => {
		const seen: Headers[] = [];
		const spy = createMcpEndpoint((headers) => {
			seen.push(headers);
			return context();
		});
		await spy(
			new Request("http://localhost:3000/mcp", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					accept: "application/json, text/event-stream",
					cookie: "session=abc",
					authorization: "Bearer xyz",
				},
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
			}),
		);
		expect(seen.length).toBeGreaterThan(0);
		for (const headers of seen) {
			expect(headers.get("cookie")).toBeNull();
			expect(headers.get("authorization")).toBeNull();
		}
	});
});

import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The Croatian market (/hr) against the SYNTHETIC database seeded from packages/etl/fixtures/hr
 * (`bun run etl:hr --source-dir packages/etl/fixtures/hr`): fictitious contracted doctors of
 * HZZO's lists and fictitious institutions of its lists of outpatient specialist care, home
 * nursing and laboratories, placed in GeoNames' counties, towns and municipalities, never real data.
 */

/** A family doctor of a health centre in Bjelovar. */
const FAMILY_DOCTOR = "/hr/lijecnik/ana-primjer-hr5550001";
/** A family doctor whose surgery is in a village of Grubišno Polje, Veliki Zdenci. */
const VILLAGE = "/hr/lijecnik/ana-uzorak-hr5550002";
/** A dentist in Split. */
const DENTIST = "/hr/lijecnik/sime-primjerovic-hr5550007";
/** A polyclinic of the outpatient specialist list, in Split and Rijeka. */
const POLYCLINIC = "/hr/ustanova/poliklinika-primjer-hrs555100001";
/** A home nursing provider named after its (made-up) nurse, in Bjelovar. */
const NURSING = "/hr/ustanova/z-nj-uzorak-ana-hrn555200001";
/** A primary-care laboratory in Split. */
const LABORATORY = "/hr/ustanova/med-lab-uzorak-petra-hrl555300002";
/**
 * A private pharmacy in Split, named after its (made-up) pharmacist without the degree the list
 * adds (`, mag. pharm.`, #350): a key derived from the list's own words.
 */
const PHARMACY = "/hr/ustanova/ljekarna-petra-uzorak-hrpd114d1f9f4";
/** A pharmacy's depot in a village of Grubišno Polje, named by its brand and street (#350). */
const DEPOT = "/hr/ustanova/ljekarna-primjer-ogledna-ulica-hrp90dcaedc83";
/** A hospital the directory places in "Grad Zagreb", placed in the district of its street. */
const HOSPITAL = "/hr/ustanova/specijalna-bolnica-primjer-hrb013b064bef";

test.use({ locale: "hr-HR" });

const PAGES = [
	"/hr",
	"/hr/obiteljska-medicina",
	"/hr/obiteljska-medicina/bjelovarsko-bilogorska",
	"/hr/obiteljska-medicina/bjelovarsko-bilogorska/bjelovar",
	"/hr/dentalna-medicina",
	"/hr/ginekologija",
	"/hr/pedijatrija",
	FAMILY_DOCTOR,
	VILLAGE,
	DENTIST,
	POLYCLINIC,
	NURSING,
	LABORATORY,
	"/hr/specijalisticka-zastita",
	"/hr/specijalisticka-zastita/splitsko-dalmatinska/split",
	"/hr/zdravstvena-njega-u-kuci/bjelovarsko-bilogorska",
	"/hr/laboratoriji",
	"/hr/fizikalna-terapija-u-kuci",
	PHARMACY,
	DEPOT,
	HOSPITAL,
	"/hr/ljekarne",
	"/hr/ljekarne/splitsko-dalmatinska/split",
	"/hr/bolnice",
	"/hr/imenik",
	"/hr/imenik/bjelovarsko-bilogorska",
	"/hr/imenik/bjelovarsko-bilogorska/bjelovar",
	"/hr/trazilica?quoi=zubar&ou=Split",
];

for (const path of PAGES) {
	test(`${path} answers 200 in Croatian with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "hr-HR");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** The sentence HZZO's open licence asks for (adapter `croatia.registries`). */
const HZZO = "Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom";

test("a family doctor's page: named as the list names them, the practice, the credits", async ({
	page,
}) => {
	await page.goto(FAMILY_DOCTOR);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Ana Primjer/);
	await expect(page.getByText("5550001", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Primjerna ulica 8/i).first()).toBeVisible();
	await expect(page.getByText(/Bjelovar$/).first()).toBeVisible();
	// HZZO's credit, with the date of its list and the page it is published on.
	await expect(page.getByText(new RegExp(`${HZZO}, .*hzzo\\.hr/`)).first()).toBeVisible();
	await expect(page.getByText(/GeoNames/).first()).toBeVisible();
	for (const foreign of ["Carte Vitale", "RPPS", "ameli", "NHS", "Assurance Maladie", "ZZZS"]) {
		await expect(page.getByText(foreign, { exact: false })).toHaveCount(0);
	}
	// Never the insured persons' count or the premises' status, which the lists publish.
	await expect(page.getByText(/osiguranih osoba/i)).toHaveCount(0);
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		/\/hr\/lijecnik\/ana-primjer-hr5550001$/,
	);
	await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);

	const data = await graphOf(page);
	const physician = data.find((item) => item["@type"] === "IndividualPhysician");
	expect(physician.name).toBe("Ana Primjer");
	expect(physician.identifier).toMatchObject({ propertyID: "HR-HZZO", value: "5550001" });
	expect(physician.medicalSpecialty).toBe("https://schema.org/PrimaryCare");
	expect(physician.potentialAction).toBeUndefined();
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("hr-HR");
});

test("a dentist's page is a Dentist's", async ({ page }) => {
	await page.goto(DENTIST);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Šime Primjerović/);
	await expect(page.getByText(/Split$/).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Dentist")).toBe(true);
});

test("a village's surgery is written with its settlement, not its town or municipality", async ({
	page,
}) => {
	await page.goto(VILLAGE);
	await expect(page.getByText(/Veliki Zdenci$/).first()).toBeVisible();
	// Its town line is the settlement with its own post office, the register's, never the head
	// office GeoNames gives the village (43290, Grubišno Polje's, #350); the municipality only
	// names the place link.
	await expect(page.getByText(/^43293 Veliki Zdenci$/).first()).toBeVisible();
	await expect(page.getByText(/43290/)).toHaveCount(0);
	await expect(page.getByText(/^\d{5} Grubišno Polje$/)).toHaveCount(0);
	// The practice is named, not coded (`P.O.Uzorak dr.Ana - opća medicina`, #350).
	await expect(page.getByText("Privatna ordinacija dr. Ana Uzorak").first()).toBeVisible();
	await expect(page.getByText(/P\.O\./)).toHaveCount(0);
});

test("a wrong name part redirects to the canonical Croatian slug, a malformed key is a 404", async ({
	page,
}) => {
	const response = await page.goto("/hr/lijecnik/pogresno-ime-hr5550001");
	expect(response?.url()).toMatch(/\/hr\/lijecnik\/ana-primjer-hr5550001$/);
	expect((await page.goto("/hr/lijecnik/ana-primjer-5550001"))?.status()).toBe(404);
	expect((await page.goto("/hr/lijecnik/nitko-hr9999999"))?.status()).toBe(404);
	// A team the lists name without a doctor has no page.
	expect((await page.goto("/hr/lijecnik/hr5559901"))?.status()).toBe(404);
});

test("an institution's page: its kind, its code, its locations and activities, never a person", async ({
	page,
}) => {
	await page.goto(POLYCLINIC);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Poliklinika Primjer/);
	await expect(page.getByText("Poliklinika", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("555100001", { exact: true }).first()).toBeVisible();
	// Both its locations, each named after it, and its contracted activities in the list's words.
	await expect(page.getByText(/Ogledna obala 3/).first()).toBeVisible();
	await expect(page.getByText(/Ogledni put 5/).first()).toBeVisible();
	await expect(
		page.getByText(/Oftalmologija, radiologija|Radiologija, oftalmologija/),
	).toBeVisible();
	await expect(page.getByText(new RegExp(`${HZZO}, .*hzzo\\.hr/`)).first()).toBeVisible();
	expect(await robotsOf(page)).toBe("index, follow");
	const data = await graphOf(page);
	const clinic = data.find((item) => item["@type"] === "MedicalClinic");
	expect(clinic?.name).toBe("Poliklinika Primjer");
	expect(clinic?.identifier).toMatchObject({ propertyID: "HR-HZZO-SKZZ", value: "555100001" });
	expect(data.some((item) => item["@type"] === "IndividualPhysician")).toBe(false);
	expect(data.some((item) => item["@type"] === "Person")).toBe(false);
	// Never the number of surgeries or the ownership, which the list publishes.
	await expect(page.getByText(/Privatno|Državno/)).toHaveCount(0);
});

test("a home nursing provider's page names the municipalities it serves", async ({ page }) => {
	await page.goto(NURSING);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Z\.nj\.Uzorak Ana/);
	await expect(page.getByText("Bjelovar, Grubišno Polje")).toBeVisible();
	await expect(page.getByText(/Primjerna ulica 5/).first()).toBeVisible();
	await expect(page.getByText(/^43000 Bjelovar$/).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "MedicalOrganization")).toBe(true);
});

test("an institution's key never reads as a doctor's, nor a doctor's as an institution's", async ({
	page,
}) => {
	const response = await page.goto("/hr/ustanova/pogresno-hrs555100001");
	expect(response?.url()).toMatch(/\/hr\/ustanova\/poliklinika-primjer-hrs555100001$/);
	const lab = await page.goto(LABORATORY);
	expect(lab?.status()).toBe(200);
	expect(page.url()).toMatch(/\/hr\/ustanova\/med-lab-uzorak-petra-hrl555300002$/);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Med\.lab\.Uzorak Petra/);
	await expect(page.getByText("Laboratorij", { exact: true }).first()).toBeVisible();
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		/\/hr\/ustanova\/med-lab-uzorak-petra-hrl555300002$/,
	);
	const types = (await graphOf(page)).map((item) => item["@type"]);
	expect(types).toContain("MedicalClinic");
	expect(types).not.toContain("IndividualPhysician");
	// A code of one list under another list's letter, or a doctor's code under a letter: no page.
	expect((await page.goto("/hr/ustanova/primjer-hrn555100001"))?.status()).toBe(404);
	expect((await page.goto("/hr/ustanova/primjer-hrs5550001"))?.status()).toBe(404);
	// A row naming two towns without an address each makes no page.
	expect((await page.goto("/hr/ustanova/dom-zdravlja-uzorak-hrs555100004"))?.status()).toBe(404);
});

test("an institution under the doctors' segment, or a doctor under the institutions', moves for good", async ({
	page,
	request,
}) => {
	const moved = async (from: string) => {
		const response = await request.get(from, { maxRedirects: 0 });
		return [response.status(), response.headers().location];
	};
	expect(await moved("/hr/lijecnik/poliklinika-primjer-hrs555100001")).toEqual([
		308,
		"/hr/ustanova/poliklinika-primjer-hrs555100001",
	]);
	expect(await moved("/hr/lijecnik/med-lab-uzorak-petra-hrl555300002/prijava")).toEqual([
		308,
		"/hr/ustanova/med-lab-uzorak-petra-hrl555300002/prijava",
	]);
	expect(await moved("/hr/ustanova/ana-primjer-hr5550001")).toEqual([
		308,
		"/hr/lijecnik/ana-primjer-hr5550001",
	]);
	expect((await request.get(FAMILY_DOCTOR, { maxRedirects: 0 })).status()).toBe(200);
	// The objection, error and "this is me" forms of an institution live under its segment.
	for (const sub of ["prijava", "uklanjanje", "to-sam-ja"]) {
		const response = await page.goto(`${POLYCLINIC}/${sub}`);
		expect(response?.status(), sub).toBe(200);
		await expect(page.getByRole("link", { name: /Poliklinika Primjer/ }).first()).toHaveAttribute(
			"href",
			/\/hr\/ustanova\/poliklinika-primjer-hrs555100001$/,
		);
	}
	// The page's own links to them, too.
	await page.goto(POLYCLINIC);
	await expect(page.locator(`a[href="${POLYCLINIC}/prijava"]`).first()).toBeAttached();
});

test("a pharmacy's and a hospital's pages, read from HZZO's .xls files", async ({
	page,
	request,
}) => {
	// Under the institutions' segment; the doctors' moves there for good.
	for (const path of [PHARMACY, HOSPITAL]) {
		const old = await request.get(path.replace("/hr/ustanova/", "/hr/lijecnik/"), {
			maxRedirects: 0,
		});
		expect([old.status(), old.headers().location]).toEqual([308, path]);
	}
	expect((await page.goto(PHARMACY))?.status()).toBe(200);
	expect(page.url()).toMatch(/\/hr\/ustanova\/ljekarna-petra-uzorak-hrpd114d1f9f4$/);
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		/\/hr\/ustanova\/ljekarna-petra-uzorak-hrpd114d1f9f4$/,
	);
	// The list's name without the pharmacist's degree (`, mag. pharm.`, #350).
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Ljekarna Petra Uzorak/);
	await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/pharm/);
	await expect(page.getByText("Ljekarna", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Ogledna obala 7/).first()).toBeVisible();
	await expect(page.getByText(/^21000 Split$/).first()).toBeVisible();
	// The list numbers no pharmacy: no HZZO code is printed, only that HZZO lists it.
	await expect(page.getByText(/^Šifra koju HZZO dodjeljuje/)).toHaveCount(0);
	await expect(page.getByText("HZZO ga navodi kao ugovornog subjekta").first()).toBeVisible();
	const data = await graphOf(page);
	expect(data.find((item) => item["@type"] === "Pharmacy")?.name).toMatch(/Ljekarna Petra Uzorak/);
	expect(data.some((item) => item["@type"] === "IndividualPhysician")).toBe(false);
	await page.goto(DEPOT);
	await expect(page.getByText("Ljekarnički depo", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Veliki Zdenci$/).first()).toBeVisible();
	expect((await page.goto(HOSPITAL))?.status()).toBe(200);
	expect(page.url()).toMatch(/\/hr\/ustanova\/specijalna-bolnica-primjer-hrb013b064bef$/);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Specijalna bolnica Primjer/);
	await expect(page.getByText(/^10000 Zagreb$/).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Hospital")).toBe(true);
	await page.goto("/hr/trazilica?quoi=ljekarna&ou=Split");
	await expect(page).toHaveURL(/\/hr\/ljekarne\/splitsko-dalmatinska\/split$/);
});

test("an institutions' listing names each one with its kind and address", async ({ page }) => {
	await page.goto("/hr/specijalisticka-zastita/splitsko-dalmatinska/split");
	const row = page
		.getByRole("listitem")
		.filter({ has: page.locator('a[href="/hr/ustanova/poliklinika-primjer-hrs555100001"]') });
	await expect(row).toContainText(/Ogledna obala 3/);
	// The kind of practice a doctor's card prints ("Ordinacija") is no institution's.
	await expect(row).not.toContainText(/Ordinacija|Dom zdravlja ·/);
	expect(await robotsOf(page)).toBe("index, follow");
	// A search by its name finds it at its own address.
	await page.goto("/hr/trazilica?quoi=Poliklinika%20Primjer");
	const found = page.locator('a[href^="/hr/ustanova/poliklinika-primjer-hrs555100001"]');
	if ((await found.count()) === 0) {
		await expect(page).toHaveURL(/\/hr\/ustanova\/poliklinika-primjer-hrs555100001/);
	} else {
		await expect(found.first()).toBeAttached();
	}
	await expect(page.locator('a[href^="/hr/lijecnik/poliklinika-primjer"]')).toHaveCount(0);
	await page.goto("/hr/trazilica?quoi=laboratorij&ou=Split");
	await expect(page).toHaveURL(/\/hr\/laboratoriji\/splitsko-dalmatinska\/split$/);
	await page.goto("/hr/trazilica?quoi=ortodont");
	await expect(page).toHaveURL(/\/hr\/specijalisticka-zastita/);
});

test("a listing names its doctors with their practice's address", async ({ page }) => {
	await page.goto("/hr/obiteljska-medicina/bjelovarsko-bilogorska/bjelovar");
	await expect(page.getByRole("heading", { level: 1 })).toContainText("Bjelovar");
	const row = page
		.getByRole("listitem")
		.filter({ has: page.locator('a[href$="/ana-primjer-hr5550001"]') });
	await expect(row).toContainText(/Primjerna ulica 8/i);
	expect(await robotsOf(page)).toBe("index, follow");
});

test("the Croatian search reads Croatian words, and a place of Croatia from another market", async ({
	page,
}) => {
	await page.goto("/hr/trazilica?quoi=zubar&ou=Split");
	await expect(page).toHaveURL(/\/hr\/dentalna-medicina\/splitsko-dalmatinska\/split$/);
	await page.goto("/fr/recherche?quoi=dentiste&ou=Split");
	await expect(page).toHaveURL(/\/hr\/dentalna-medicina\/splitsko-dalmatinska\/split$/);
	await page.goto("/fr/recherche?ou=Croatie");
	await expect(page).toHaveURL(/\/hr$/);
});

test("Croatia's sitemaps list its pages at their Croatian paths", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/hr/pages-0.xml");
	const pages = await (await request.get("/sitemaps/hr/pages-0.xml")).text();
	expect(pages).toContain("/hr/impresum");
	expect(pages).toContain("/hr/pristupacnost");
	const doctors = await sitemapOf(request, "hr", "praticiens");
	expect(doctors).toContain("/hr/lijecnik/ana-primjer-hr5550001");
	expect(doctors).toContain("/hr/ustanova/poliklinika-primjer-hrs555100001");
	expect(doctors).not.toContain("/hr/lijecnik/poliklinika-primjer");
	expect(doctors).not.toContain("/praticien/");
});

test("an institution speaks as one: its key, its notes, its counts, its list's date (#292)", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	const main = page.locator("main");
	// A pharmacy's key is Apercura's, said so; never "Šifra liječnika", never "the doctor".
	await expect(page.getByText("Ključ stranice (Apercura)").first()).toBeVisible();
	await expect(page.getByText(/Ustanova stranicu još nije dopunila/).first()).toBeVisible();
	await expect(page.getByRole("heading", { name: "Lokacije" })).toBeVisible();
	await expect(page.getByText("Vrsta ustanove", { exact: true }).first()).toBeVisible();
	await expect(main.getByText(/liječni/i)).toHaveCount(0);
	// Its list's own date beside the day of the import.
	await expect(
		page.getByText(/Popis ugovorenih ljekarni u RH: stanje \d+\. \S+ \d{4}\./),
	).toBeVisible();
	await expect(page.locator('meta[name="description"]')).toHaveAttribute(
		"content",
		/lokacije i adrese/,
	);
	// No HZZO identifier claimed for a key Apercura derives.
	const pharmacy = (await graphOf(page)).find((item) => item["@type"] === "Pharmacy");
	expect(pharmacy?.identifier).toBeUndefined();
	await page.goto(HOSPITAL);
	expect(
		(await graphOf(page)).find((item) => item["@type"] === "Hospital")?.identifier,
	).toBeUndefined();
	// HZZO's own code of a polyclinic keeps its name.
	await page.goto(POLYCLINIC);
	await expect(page.getByText("Šifra (HZZO)").first()).toBeVisible();

	// Listings of institutions count institutions; doctors' listings count doctors.
	await page.goto("/hr/ljekarne/splitsko-dalmatinska/split");
	await expect(page.getByText(/navode \d+ ustanov\S* s lokacijom u mjestu Split/)).toBeVisible();
	await expect(main.getByText(/\d+ liječni|s ordinacijom/)).toHaveCount(0);
	await page.goto("/hr/obiteljska-medicina/bjelovarsko-bilogorska/bjelovar");
	await expect(page.getByText(/navode \d+ liječnika s ordinacijom/)).toBeVisible();
	// The home: a listing's tile in its own words, never a pharmacy counted as a doctor.
	await page.goto("/hr");
	await expect(
		page
			.locator('a[href="/hr/ljekarne"]')
			.filter({ hasText: /ustanov/ })
			.first(),
	).toBeVisible();
	await expect(page.locator('a[href="/hr/ljekarne"]').filter({ hasText: /liječnik/ })).toHaveCount(
		0,
	);
});

test("a Zagreb institution is in the district of its street, else in the city as a whole (#292)", async ({
	page,
}) => {
	// The hospital's directory writes only "Grad Zagreb": its street's district, never Sljeme.
	await page.goto(HOSPITAL);
	await expect(page.getByText("Novi Zagreb - zapad").first()).toBeVisible();
	await expect(page.getByText(/Sljeme/)).toHaveCount(0);
	// The pharmacies on the city's listing: by district, and one in the city as a whole.
	await page.goto("/hr/ljekarne/grad-zagreb");
	await expect(page.getByText("Ljekarna Ogledna").first()).toBeVisible();
	await expect(page.getByText(/Gornji grad - Medveščak/)).toHaveCount(0);
	// A chain's pharmacies read apart, by their street, and by its number on a shared street (#350).
	await expect(page.getByText("Ljekarna Ogledna, Primjerna ulica 3").first()).toBeVisible();
	await expect(page.getByText("Ljekarna Ogledna, Primjerna ulica 14").first()).toBeVisible();
	await expect(page.getByText("Ljekarna Ogledna, Nepoznata ulica").first()).toBeVisible();
});

test("“Tko?” suggests an institution among the establishments, never as a person (#350)", async ({
	page,
}) => {
	const response = await page.request.get(
		`/api/trpc/search.who?input=${encodeURIComponent(
			JSON.stringify({ json: { q: "Specijalna bolnica Primjer", locale: "hr-HR" } }),
		)}`,
	);
	expect(response.ok()).toBe(true);
	const { result } = (await response.json()) as {
		result: {
			data: {
				json: {
					establishments: { slug: string; name: string; page: string }[];
					practitioners: { firstName: string }[];
				};
			};
		};
	};
	expect(result.data.json.establishments).toContainEqual(
		expect.objectContaining({
			slug: "specijalna-bolnica-primjer-hrb013b064bef",
			name: "Specijalna bolnica Primjer",
			page: "practitioner",
		}),
	);
	expect(result.data.json.practitioners.filter((person) => !person.firstName)).toEqual([]);
});

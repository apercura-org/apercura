import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";

/*
 * The Croatian market (/hr) against the SYNTHETIC database seeded from packages/etl/fixtures/hr
 * (`bun run etl:hr --source-dir packages/etl/fixtures/hr`): fictitious contracted doctors of
 * HZZO's lists, placed in GeoNames' counties, towns and municipalities, never real data.
 */

/** A family doctor of a health centre in Bjelovar. */
const FAMILY_DOCTOR = "/hr/lijecnik/ana-primjer-hr5550001";
/** A family doctor whose surgery is in a village of Grubišno Polje, Veliki Zdenci. */
const VILLAGE = "/hr/lijecnik/ana-uzorak-hr5550002";
/** A dentist in Split. */
const DENTIST = "/hr/lijecnik/sime-primjerovic-hr5550007";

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
	// Its town line is the settlement with its postcode; the municipality only names the place link.
	await expect(page.getByText(/^\d{5} Veliki Zdenci$/).first()).toBeVisible();
	await expect(page.getByText(/^\d{5} Grubišno Polje$/)).toHaveCount(0);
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
	const doctors = await (await request.get("/sitemaps/hr/praticiens-0.xml")).text();
	expect(doctors).toContain("/hr/lijecnik/ana-primjer-hr5550001");
	expect(doctors).not.toContain("/praticien/");
});

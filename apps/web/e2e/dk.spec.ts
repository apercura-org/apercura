import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The Danish market (/dk) against the SYNTHETIC database seeded from packages/etl/fixtures/dk
 * (`bun run etl:places --country dk --source-dir packages/etl/fixtures/dk`, then `bun run etl:dk
 * --source-dir packages/etl/fixtures/dk --offline`): fictitious pharmacies and branches of the
 * Danish Medicines Agency's list, placed by their postcode in GeoNames' municipalities, never real
 * data. A unit's key is its pharmacy number, and its branch number after `f`, so the slugs below
 * are stable.
 */

const PHARMACY = "/dk/virksomhed/koebenhavn-eksempel-apotek-ap9001";
const BRANCH = "/dk/virksomhed/frederiksberg-svane-eksempel-apotek-filial-ap9002f1";
const HELLERUP_PHARMACY = "/dk/virksomhed/hellerup-loeve-proeve-apotek-ap9010";
const AARHUS_PHARMACY = "/dk/virksomhed/aarhus-loeve-proeve-apotek-ap9022";
const COPENHAGEN_PHARMACIES = "/dk/apoteker/oestdanmark/koebenhavn";
const GENTOFTE_PHARMACIES = "/dk/apoteker/oestdanmark/gentofte";

test.use({ locale: "da-DK" });

const PAGES = [
	"/dk",
	"/dk/apoteker",
	"/dk/apoteker/oestdanmark",
	COPENHAGEN_PHARMACIES,
	"/dk/apoteker/midtjylland/viborg",
	PHARMACY,
	BRANCH,
	HELLERUP_PHARMACY,
	"/dk/oversigt",
	"/dk/oversigt/syddanmark",
	"/dk/om",
	"/dk/soeg?quoi=apotek",
];

for (const path of PAGES) {
	test(`${path} answers 200 in Danish with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "da-DK");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** The credit the Medicines Agency's permission asks for (adapter `denmark.registries`). */
const CREDIT = "Kilde: Lægemiddelstyrelsen";
const PLACES = "GeoNames, geonames.org (CC BY 4.0)";

test("a pharmacy's page: its number, the agency's credit, no map pin, no booking, no phone promised", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/København Eksempel Apotek/);
	await expect(page.getByText("Apotek", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Apoteksnummer", { exact: true })).toBeVisible();
	await expect(page.getByText("9001", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Eksempelvej 1", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/1050 København K/).first()).toBeVisible();
	await expect(page.getByText(CREDIT).first()).toBeVisible();
	await expect(page.getByText(PLACES).first()).toBeVisible();
	// The list gives no phone: the page says so, and offers no call.
	await expect(page.getByRole("link", { name: /^Ring / })).toHaveCount(0);
	for (const foreign of [
		"Carte Vitale",
		"RPPS",
		"ameli",
		"NHS",
		"Assurance Maladie",
		"GLN",
		"KvK",
	]) {
		await expect(page.getByText(foreign, { exact: true })).toHaveCount(0);
	}
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		new RegExp(`${PHARMACY}$`),
	);
	await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);

	const data = await graphOf(page);
	const pharmacy = data.find((item) => item["@type"] === "Pharmacy");
	expect(pharmacy.name).toBe("København Eksempel Apotek");
	expect(pharmacy.identifier).toMatchObject({ propertyID: "DK-LMST", value: "9001" });
	expect(pharmacy.potentialAction).toBeUndefined();
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("da-DK");
});

test("a branch reads as a branch of its pharmacy, numbered after it", async ({ page }) => {
	await page.goto(BRANCH);
	await expect(page.getByText("Apoteksfilial", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Filialnummer", { exact: true })).toBeVisible();
	await expect(page.getByText("9002-1", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Filial af apotek nr\. 9002/).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Pharmacy")).toBe(true);
});

test("a postal district that is not a municipality is printed, the page in its municipality", async ({
	page,
}) => {
	await page.goto(HELLERUP_PHARMACY);
	// The address prints the postal district, the page sits in Gentofte.
	await expect(page.getByText(/2900 Hellerup/).first()).toBeVisible();
	await page.goto(GENTOFTE_PHARMACIES);
	// The listing's cards print the district too, as the page does (#278): Charlottenlund and
	// Hellerup, never Gentofte, their municipality.
	await expect(page.getByText(/2920 Charlottenlund/).first()).toBeVisible();
	await expect(page.getByText(/29\d\d Gentofte/)).toHaveCount(0);
	await page.goto("/dk/soeg?quoi=Hellerup+L%C3%B8ve");
	await expect(page.getByText(/2900 Hellerup/).first()).toBeVisible();
	await page.goto(HELLERUP_PHARMACY);
	expect((await graphOf(page)).find((item) => item["@type"] === "Pharmacy")?.address).toMatchObject(
		{ addressLocality: "Hellerup", postalCode: "2900" },
	);
	// The agency's spelling of a district is kept as it writes it.
	await page.goto(AARHUS_PHARMACY);
	await expect(page.getByText(/8000 Århus C/).first()).toBeVisible();
});

test("an online-only pharmacy has no page, and a key without its letters none either", async ({
	request,
}) => {
	expect((await request.get("/dk/virksomhed/eksempel-internetapotek-ap9172")).status()).toBe(404);
	expect((await request.get("/dk/virksomhed/koebenhavn-eksempel-apotek-9001")).status()).toBe(404);
});

test("the home is Denmark's, in Danish, with Danish samples and the list's date", async ({
	page,
}) => {
	await page.goto("/dk");
	await expect(page.locator("html")).toHaveAttribute("lang", "da-DK");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Find et apotek i Danmark/);
	await expect(page.getByText(/Eksempel/).first()).toBeVisible();
	await expect(page.getByText(/Lægemiddelstyrelsen/).first()).toBeVisible();
	// No phone is promised: the list has none.
	await expect(page.getByText("Find vej", { exact: true }).first()).toBeVisible();
});

test("the regions are those of 2027: Region Østdanmark holds Copenhagen and Køge", async ({
	page,
}) => {
	await page.goto("/dk/apoteker");
	for (const region of [
		"Region Nordjylland",
		"Region Midtjylland",
		"Region Syddanmark",
		"Region Østdanmark",
	]) {
		await expect(page.getByRole("link", { name: new RegExp(region) }).first()).toBeVisible();
	}
	await expect(page.getByText("Region Hovedstaden")).toHaveCount(0);
	await page.goto("/dk/apoteker/oestdanmark");
	await expect(page.getByRole("link", { name: /København/ }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Køge/ }).first()).toBeVisible();
});

test("a search for a Danish place and kind lands on its listing", async ({ request }) => {
	for (const [from, to] of [
		["/dk/soeg?quoi=apotek&ou=K%C3%B8benhavn", COPENHAGEN_PHARMACIES],
		// A postal district GeoNames gives the municipality: Hellerup is in Gentofte.
		["/dk/soeg?quoi=apotek&ou=Hellerup", GENTOFTE_PHARMACIES],
		// A postcode, four digits, read as Denmark's.
		["/dk/soeg?quoi=apotek&ou=2900", GENTOFTE_PHARMACIES],
		// From another market, in that market's words.
		["/fr/recherche?quoi=pharmacie&ou=Viborg", "/dk/apoteker/midtjylland/viborg"],
	] as const) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status(), from).toBe(307);
		const location = new URL(response.headers().location ?? "", "http://localhost");
		expect(decodeURIComponent(location.pathname + location.search), from).toBe(to);
	}
});

test("the sitemaps list Denmark's pages under /sitemaps/dk", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/dk/");
	const pages = await sitemapOf(request, "dk", "praticiens");
	expect(pages).toContain(`${PHARMACY}<`);
});

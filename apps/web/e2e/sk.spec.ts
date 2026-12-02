import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The Slovak market (/sk) against the SYNTHETIC database seeded from packages/etl/fixtures/sk
 * (`bun run etl:places --country sk --source-dir packages/etl/fixtures/sk`, then `bun run etl:sk
 * --source-dir packages/etl/fixtures/sk --offline`): fictitious facilities and pharmacies of the
 * Banská Bystrica and Trnava regions' eVÚC layers, placed in GeoNames' municipalities, never real
 * data. A pharmacy's and a Trnava facility's key is its register number, a Banská Bystrica
 * facility's a hash of its provider, kind, name and address, so the slugs below are stable.
 */

const DOCTOR_NAMED =
	"/sk/zariadenie/vseobecna-ambulancia-pre-dospelych-mudr-jan-priklad-zvolen-vzor-med-s-r-o-b5140055959";
const PHARMACY = "/sk/zariadenie/lekaren-priklad-bl99001";
const TRNAVA_FACILITY =
	"/sk/zariadenie/vseobecna-ambulancia-pre-dospelych-mudr-eva-prikladova-trnava-mudr-eva-prikladov-t990001";
const TRNAVA_PHARMACY = "/sk/zariadenie/lekaren-priklad-1-tl99501";
const BANSKA_BYSTRICA_PHARMACIES = "/sk/lekarne/banska-bystrica/banska-bystrica";

test.use({ locale: "sk-SK" });

const PAGES = [
	"/sk",
	"/sk/lekarne",
	"/sk/lekarne/banska-bystrica",
	BANSKA_BYSTRICA_PHARMACIES,
	"/sk/zubne-ambulancie/zvolen/zvolen",
	DOCTOR_NAMED,
	PHARMACY,
	TRNAVA_FACILITY,
	TRNAVA_PHARMACY,
	"/sk/adresar",
	"/sk/o-projekte",
	"/sk/vyhladavanie?quoi=lek%C3%A1re%C5%88",
];

for (const path of PAGES) {
	test(`${path} answers 200 in Slovak with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "sk-SK");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** The credits of the registers (adapter `slovakia.registries`). */
const BBSK_PHARMACIES =
	"Zdroj: Banskobystrický samosprávny kraj, eVÚC – Register humánnej farmácie (CC BY)";
const BBSK_FACILITIES =
	"Zdroj: Banskobystrický samosprávny kraj, eVÚC – Register zdravotníctva (CC BY)";
const TTSK = "Zdroj: Trnavský samosprávny kraj, eVÚC (CC BY 4.0)";
const PLACES = "GeoNames, geonames.org (CC BY 4.0)";

test("a facility named after its doctor says first what it is, and keeps its name", async ({
	page,
}) => {
	await page.goto(DOCTOR_NAMED);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/Všeobecná ambulancia pre dospelých, MUDr\. Ján Príklad, Zvolen, \(Vzor Med s\.r\.o\.\)/,
	);
	await expect(
		page.getByText("Všeobecná ambulancia pre dospelých", { exact: true }).first(),
	).toBeVisible();
	await expect(page.getByText(BBSK_FACILITIES).first()).toBeVisible();
	await expect(page.getByText(PLACES).first()).toBeVisible();
	// Its register numbers providers, not facilities: the page says which register lists it.
	await expect(
		page.getByText("Register zdravotníctva Banskobystrického samosprávneho kraja (eVÚC)").first(),
	).toBeVisible();
	await expect(page.getByText(/Príkladová 12\/3/).first()).toBeVisible();
	await expect(page.getByText(/960 01 Zvolen/).first()).toBeVisible();
	// Its fixed line, never the mobile number nor the e-mail the layer gives.
	await expect(page.getByRole("link", { name: /045 555 01 01/ }).first()).toBeVisible();
	const text = (await page.locator("body").textContent()) ?? "";
	expect(text).not.toContain("900 000 001");
	expect(text).not.toContain("jan.priklad@example.org");
	const data = await graphOf(page);
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	expect(await robotsOf(page)).toBe("index, follow");
});

test("a pharmacy's page: its number in the register, the region's credit, never its representative", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Lekáreň Príklad/);
	await expect(page.getByText("Verejná lekáreň", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Číslo lekárne (eVÚC)", { exact: true })).toBeVisible();
	await expect(page.getByText("99001", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(BBSK_PHARMACIES).first()).toBeVisible();
	const text = (await page.locator("body").textContent()) ?? "";
	for (const personal of ["Mária Vzorová", "PharmDr.", "lekaren@example.org", "900 000 009"]) {
		expect(text, personal).not.toContain(personal);
	}
	for (const foreign of ["Carte Vitale", "RPPS", "ameli", "NHS", "Assurance Maladie", "NRPZS"]) {
		await expect(page.getByText(foreign, { exact: true })).toHaveCount(0);
	}
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		new RegExp(`${PHARMACY}$`),
	);
	const pharmacy = (await graphOf(page)).find((item) => item["@type"] === "Pharmacy");
	expect(pharmacy?.name).toBe("Lekáreň Príklad");
});

test("a Trnava page says how old its data is, and credits the Trnava region", async ({ page }) => {
	await page.goto(TRNAVA_FACILITY);
	await expect(page.getByText(TTSK).first()).toBeVisible();
	await expect(page.getByText(/august 2023/i).first()).toBeVisible();
	await expect(page.getByText("Číslo zariadenia (eVÚC)", { exact: true })).toBeVisible();
	await page.goto(TRNAVA_PHARMACY);
	await expect(page.getByText(/december 2024/i).first()).toBeVisible();
});

test("closed facilities and ambulance bases have no page, and a key without its letters none either", async ({
	request,
}) => {
	expect((await request.get("/sk/zariadenie/lekaren-priklad-99001")).status()).toBe(404);
	expect((await request.get("/sk/vyhladavanie?quoi=Vzor+Neuro")).status()).toBe(200);
});

test("the home is Slovakia's, in Slovak, and says only two regions are covered", async ({
	page,
}) => {
	await page.goto("/sk");
	await expect(page.locator("html")).toHaveAttribute("lang", "sk-SK");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/Nájdite ambulanciu, zubára alebo lekáreň na Slovensku/,
	);
	await expect(page.getByText(/Ostatných šesť krajov/).first()).toBeVisible();
	await expect(page.getByText(/Príklad|Vzor/).first()).toBeVisible();
});

test("the regions are the market's eight, the districts of the two covered list their facilities", async ({
	page,
}) => {
	await page.goto("/sk/lekarne");
	await expect(page.getByText(/Ostatných šesť krajov/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Banská Bystrica/ }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Trnava/ }).first()).toBeVisible();
	await page.goto(BANSKA_BYSTRICA_PHARMACIES);
	await expect(page.getByRole("link", { name: /Lekáreň Príklad/ }).first()).toBeVisible();
});

test("a search for a Slovak place and kind lands on its listing", async ({ request }) => {
	for (const [from, to] of [
		["/sk/vyhladavanie?quoi=lek%C3%A1re%C5%88&ou=Bansk%C3%A1+Bystrica", BANSKA_BYSTRICA_PHARMACIES],
		// A postcode, `974 01`, read as Slovakia's.
		["/sk/vyhladavanie?quoi=lek%C3%A1re%C5%88&ou=974+01", BANSKA_BYSTRICA_PHARMACIES],
		["/sk/vyhladavanie?quoi=zub%C3%A1r&ou=Zvolen", "/sk/zubne-ambulancie/zvolen/zvolen"],
	] as const) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status(), from).toBe(307);
		const location = new URL(response.headers().location ?? "", "http://localhost");
		expect(decodeURIComponent(location.pathname + location.search), from).toBe(to);
	}
});

test("a search in a region not covered yet says so, and names the regions that are", async ({
	page,
}) => {
	for (const where of ["Košice", "Nitra", "Bratislava"]) {
		await page.goto(`/sk/vyhladavanie?quoi=lek%C3%A1re%C5%88&ou=${encodeURIComponent(where)}`);
		await expect(page.getByText(/zatiaľ nepokryté/).first()).toBeVisible();
		await expect(page.getByText(/Banskobystrický kraj/).first()).toBeVisible();
		await expect(page.getByText(/Trnavský kraj/).first()).toBeVisible();
		// Never "check the spelling".
		await expect(page.getByText(/Skontrolujte pravopis/)).toHaveCount(0);
	}
});

test("the sitemaps list Slovakia's pages under /sitemaps/sk", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/sk/");
	const pages = await sitemapOf(request, "sk", "praticiens");
	expect(pages).toContain(`${PHARMACY}<`);
});

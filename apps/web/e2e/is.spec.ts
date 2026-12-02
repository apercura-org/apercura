import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The Icelandic market (/is) against the SYNTHETIC database seeded from packages/etl/fixtures/is
 * (`bun run etl:places --country is --source-dir packages/etl/fixtures/is`, then `bun run etl:is
 * --source-dir packages/etl/fixtures/is --offline`): fictitious pharmacies, branches and medical
 * centres of the Icelandic Medicines Agency's lists, placed by their postcode in GeoNames'
 * municipalities, never real data. A place's key is derived from its kind and name, so the slugs
 * below are stable.
 */

const PHARMACY = "/is/starfsstod/daemaapotek-reykjavik-1-aa7f96ece12";
const BRANCH = "/is/starfsstod/profunarlyf-reykjavik-2-lyfjautibu-b-alftanes-u2c11870c7e";
const HUSAVIK_PHARMACY = "/is/starfsstod/daemaapotek-husavik-21-a940d2c01d4";
const MEDICAL_CENTRE = "/is/starfsstod/daemalaeknastodin-lbb9a5d8a3c";
const REYKJAVIK_PHARMACIES = "/is/lyfjabudir/hofudborgarsvaedid/reykjavik";
const NORDURTHING_PHARMACIES = "/is/lyfjabudir/nordurland-eystra/nordurthing";

test.use({ locale: "is-IS" });

const PAGES = [
	"/is",
	"/is/lyfjabudir",
	"/is/lyfjabudir/hofudborgarsvaedid",
	REYKJAVIK_PHARMACIES,
	"/is/lyfjautibu",
	"/is/laeknastodvar",
	PHARMACY,
	BRANCH,
	MEDICAL_CENTRE,
	HUSAVIK_PHARMACY,
	"/is/yfirlit",
	"/is/yfirlit/sudurland",
	"/is/um",
	"/is/leit?quoi=ap%C3%B3tek",
];

for (const path of PAGES) {
	test(`${path} answers 200 in Icelandic with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "is-IS");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** The credit the Medicines Agency's disclaimer asks for (adapter `iceland.registries`). */
const CREDIT = "Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/apotek";
const PLACES = "GeoNames, geonames.org (CC BY 4.0)";

test("a pharmacy's page: its list, the agency's credit, its phone, no map pin, no booking", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Dæmaapótek Reykjavík 1/);
	await expect(page.getByText("Apótek", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Skráð af", { exact: true })).toBeVisible();
	await expect(
		page.getByText(/Lyfjastofnun, á lista hennar yfir öll apótek/).first(),
	).toBeVisible();
	await expect(page.getByText("Dæmagata 1", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/101 Reykjavík/).first()).toBeVisible();
	await expect(page.getByText(CREDIT).first()).toBeVisible();
	await expect(page.getByText(PLACES).first()).toBeVisible();
	// The list gives its phone: the page offers the call, in Iceland's form.
	await expect(page.getByRole("link", { name: /410 9000/ }).first()).toHaveAttribute(
		"href",
		"tel:+3544109000",
	);
	// Never the pharmacist who holds the licence, nor the fax or the e-mail the list gives.
	for (const unread of ["Jóna Dæmadóttir", "example.invalid", "430 9500", "000000-0000"]) {
		await expect(page.getByText(unread)).toHaveCount(0);
	}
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
	expect(pharmacy.name).toBe("Dæmaapótek Reykjavík 1");
	expect(pharmacy.identifier).toMatchObject({ propertyID: "IS-APOTEK", value: "a7f96ece12" });
	expect(pharmacy.potentialAction).toBeUndefined();
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("is-IS");
});

test("a branch reads as a pharmacy branch, a medical centre as one, without its company form", async ({
	page,
}) => {
	await page.goto(BRANCH);
	await expect(page.getByText("Lyfjaútibú", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/sem lyfjaútibú/).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Pharmacy")).toBe(true);
	await page.goto(MEDICAL_CENTRE);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Dæmalæknastöðin$/);
	await expect(page.getByText("Læknastöð", { exact: true }).first()).toBeVisible();
	await expect(
		page.getByText("Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/laeknastodvar").first(),
	).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "MedicalClinic")).toBe(true);
});

test("a post town that is not a municipality is printed, the page in its municipality", async ({
	page,
}) => {
	await page.goto(HUSAVIK_PHARMACY);
	// The address prints the post town, the page sits in Norðurþing.
	await expect(page.getByText(/640 Húsavík/).first()).toBeVisible();
	await page.goto(NORDURTHING_PHARMACIES);
	await expect(page.getByText(/640 Húsavík/).first()).toBeVisible();
	await expect(page.getByText(/640 Norðurþing/)).toHaveCount(0);
	await page.goto(HUSAVIK_PHARMACY);
	expect((await graphOf(page)).find((item) => item["@type"] === "Pharmacy")?.address).toMatchObject(
		{ addressLocality: "Húsavík", postalCode: "640" },
	);
	// A post town the list writes in the dative is printed in the nominative.
	await page.goto("/is/lyfjabudir/hofudborgarsvaedid/kopavogur");
	await expect(page.getByText(/203 Kópavogur/).first()).toBeVisible();
	await expect(page.getByText(/203 Kópavogi/)).toHaveCount(0);
});

test("a key without its kind's letter has no page", async ({ request }) => {
	expect((await request.get("/is/starfsstod/daemaapotek-reykjavik-1-a7f96ece12")).status()).toBe(
		404,
	);
	expect((await request.get("/is/starfsstod/daemaapotek-reykjavik-1-xa7f96ece12")).status()).toBe(
		404,
	);
});

test("the home is Iceland's, in Icelandic, with Icelandic samples and a call promised", async ({
	page,
}) => {
	await page.goto("/is");
	await expect(page.locator("html")).toHaveAttribute("lang", "is-IS");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/Finndu apótek eða læknastöð á Íslandi/,
	);
	await expect(page.getByText(/Dæma/).first()).toBeVisible();
	await expect(page.getByText(/Lyfjastofnun/).first()).toBeVisible();
	// Most pages have a phone: the home says to call.
	await expect(page.getByText(/^Hringdu/).first()).toBeVisible();
});

test("the eight regions, Norðurland eystra holding Akureyri and Norðurþing", async ({ page }) => {
	await page.goto("/is/lyfjabudir");
	for (const region of ["Höfuðborgarsvæðið", "Norðurland eystra", "Suðurland", "Austurland"]) {
		await expect(page.getByRole("link", { name: new RegExp(region) }).first()).toBeVisible();
	}
	await page.goto("/is/lyfjabudir/nordurland-eystra");
	await expect(page.getByRole("link", { name: /Akureyri/ }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Norðurþing/ }).first()).toBeVisible();
});

test("a search for an Icelandic place and kind lands on its listing", async ({ request }) => {
	for (const [from, to] of [
		["/is/leit?quoi=ap%C3%B3tek&ou=Reykjav%C3%ADk", REYKJAVIK_PHARMACIES],
		// A post town GeoNames gives the municipality: Húsavík is in Norðurþing.
		["/is/leit?quoi=ap%C3%B3tek&ou=H%C3%BAsav%C3%ADk", NORDURTHING_PHARMACIES],
		// A postcode, three digits, read as Iceland's.
		["/is/leit?quoi=ap%C3%B3tek&ou=640", NORDURTHING_PHARMACIES],
		// From another market, in that market's words.
		["/fr/recherche?quoi=pharmacie&ou=Akureyri", "/is/lyfjabudir/nordurland-eystra/akureyri"],
	] as const) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status(), from).toBe(307);
		const location = new URL(response.headers().location ?? "", "http://localhost");
		expect(decodeURIComponent(location.pathname + location.search), from).toBe(to);
	}
});

test("the sitemaps list Iceland's pages under /sitemaps/is", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/is/");
	const pages = await sitemapOf(request, "is", "praticiens");
	expect(pages).toContain(`${PHARMACY}<`);
});

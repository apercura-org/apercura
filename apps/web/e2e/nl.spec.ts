import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The Dutch market (/nl) against the SYNTHETIC database seeded from packages/etl/fixtures/nl
 * (`bun run etl:places --country nl --source-dir packages/etl/fixtures/nl`, then `bun run etl:nl
 * --source-dir packages/etl/fixtures/nl --offline`): fictitious pharmacies of the IGJ register and
 * hospital locations of RIVM's list and GP out-of-hours posts of RIVM's map, placed in CBS's
 * provinces and municipalities and located at the location server's answers of the fixture, never
 * real data. A pharmacy's key is its KvK establishment number, a hospital location's and a post's
 * RIVM's number, so the slugs below are stable.
 */

const PHARMACY = "/nl/zorglocatie/voorbeeldapotheek-centrum-a990000000001";
const HELLEVOETSLUIS_PHARMACY = "/nl/zorglocatie/apotheek-de-proefpolder-a990000000006";
const NEW_ADDRESS_PHARMACY = "/nl/zorglocatie/apotheek-nieuwbouw-proef-a990000000012";
const HOSPITAL = "/nl/zorglocatie/voorbeeld-ziekenhuis-utrecht-z990101";
const AMSTERDAM_PHARMACIES = "/nl/apotheek/noord-holland/amsterdam";
const GOES_CLINICS = "/nl/buitenpolikliniek/zeeland/goes";
/** A GP out-of-hours post of RIVM's map, in Sneek (a town of Súdwest-Fryslân). */
const POST = "/nl/zorglocatie/huisartsenpost-sneek-h9902";
const SNEEK_POSTS = "/nl/huisartsenpost/fryslan/sudwest-fryslan";

test.use({ locale: "nl-NL" });

const PAGES = [
	"/nl",
	"/nl/apotheek",
	"/nl/apotheek/noord-holland",
	AMSTERDAM_PHARMACIES,
	"/nl/ziekenhuis",
	"/nl/ziekenhuis/utrecht/utrecht",
	GOES_CLINICS,
	"/nl/huisartsenpost",
	SNEEK_POSTS,
	POST,
	PHARMACY,
	HELLEVOETSLUIS_PHARMACY,
	HOSPITAL,
	"/nl/overzicht",
	"/nl/overzicht/zuid-holland",
	"/nl/over",
	"/nl/zoeken?quoi=apotheek",
];

for (const path of PAGES) {
	test(`${path} answers 200 in Dutch with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "nl-NL");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** Each source's credit (adapter `netherlands.registries`), word for word. */
const REGISTER =
	"Register van gevestigde apothekers: Inspectie Gezondheidszorg en Jeugd (IGJ), CC0 1.0; bewerkt door Apercura";
const HOSPITALS = "Bron: VZinfo.nl, RIVM";
const POSTS = "Bron: VZinfo.nl, RIVM (gebaseerd op de Benchmark huisartsenspoedposten van InEen)";
const PLACES = "Provincies en gemeenten: Bron: CBS, CC BY 4.0";
const ADDRESSES = "Adressen en ligging: BAG, Kadaster, via PDOK Locatieserver, CC0 1.0";

/** What the register's fixture writes in its pharmacist columns, and the business's KvK number. */
const NEVER_READ = ["Testpersoon", "99999999901", "99000001"];

test("a pharmacy's page: its establishment number, its credits, a map pin, no booking", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Voorbeeldapotheek Centrum/);
	await expect(page.getByText("Apotheek", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("KvK-vestigingsnummer", { exact: true })).toBeVisible();
	await expect(page.getByText("990000000001", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Voorbeeldstraat 12").first()).toBeVisible();
	await expect(page.getByText(/1012 AB Amsterdam/).first()).toBeVisible();
	await expect(page.getByText(REGISTER).first()).toBeVisible();
	await expect(page.getByText(PLACES).first()).toBeVisible();
	await expect(page.getByText(ADDRESSES).first()).toBeVisible();
	for (const foreign of ["Carte Vitale", "RPPS", "ameli", "NHS", "Assurance Maladie", "GLN"]) {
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
	expect(pharmacy.name).toBe("Voorbeeldapotheek Centrum");
	expect(pharmacy.identifier).toMatchObject({ propertyID: "NL-KVK", value: "990000000001" });
	expect(pharmacy.potentialAction).toBeUndefined();
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("nl-NL");
});

test("the register's pharmacists and the business's KvK number never reach a page", async ({
	request,
}) => {
	for (const path of [PHARMACY, HELLEVOETSLUIS_PHARMACY, AMSTERDAM_PHARMACIES, "/nl/apotheek"]) {
		const html = await (await request.get(path)).text();
		for (const word of NEVER_READ) expect(html, `${path} ${word}`).not.toContain(word);
	}
});

test("a town that is not a municipality is placed in the municipality the BAG names", async ({
	page,
}) => {
	await page.goto(HELLEVOETSLUIS_PHARMACY);
	// The address prints the town, the page sits in Voorne aan Zee.
	await expect(page.getByText(/3221 LM Hellevoetsluis/).first()).toBeVisible();
	await page.goto("/nl/apotheek/zuid-holland/voorne-aan-zee");
	await expect(page.getByRole("link", { name: /Apotheek De Proefpolder/ }).first()).toBeVisible();
	// The listing's card and the search's print the town too, as the page does (#278).
	await expect(page.getByText(/3221 LM Hellevoetsluis/).first()).toBeVisible();
	await expect(page.getByText(/3221 LM Voorne aan Zee/)).toHaveCount(0);
	await page.goto("/nl/zoeken?quoi=De+Proefpolder");
	await expect(page.getByText(/3221 LM Hellevoetsluis/).first()).toBeVisible();
	await expect(page.getByText(/3221 LM Voorne aan Zee/)).toHaveCount(0);
	const pharmacy = await page.goto(HELLEVOETSLUIS_PHARMACY);
	expect(pharmacy?.status()).toBe(200);
	const data = await graphOf(page);
	expect(data.find((item) => item["@type"] === "Pharmacy")?.address).toMatchObject({
		addressLocality: "Hellevoetsluis",
	});
});

test("an address the BAG does not know is still listed, at its postcode", async ({ page }) => {
	const response = await page.goto(NEW_ADDRESS_PHARMACY);
	expect(response?.status()).toBe(200);
	await expect(page.getByText(/3011 KL Rotterdam/).first()).toBeVisible();
});

test("a hospital location reads as a hospital, with RIVM's number and credit", async ({ page }) => {
	await page.goto(HOSPITAL);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Voorbeeld Ziekenhuis Utrecht/);
	await expect(page.getByText("Ziekenhuis", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("RIVM-locatienummer", { exact: true })).toBeVisible();
	await expect(page.getByText(HOSPITALS).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Hospital")).toBe(true);
	await page.goto(GOES_CLINICS);
	await expect(
		page.getByRole("link", { name: /Voorbeeld Ziekenhuis Polikliniek Goes/ }).first(),
	).toBeVisible();
});

test("a GP out-of-hours post reads as a post, in the town the BAG gives, with RIVM's credit", async ({
	page,
	request,
}) => {
	await page.goto(POST);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Huisartsenpost Sneek/);
	await expect(page.getByText("Huisartsenpost", { exact: true }).first()).toBeVisible();
	// The map gives a point and no address: the page prints the BAG's town, never a street.
	await expect(page.getByText("Sneek", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(POSTS).first()).toBeVisible();
	await expect(page.getByText(PLACES).first()).toBeVisible();
	// No phone: the map has none, and the page promises none (#314).
	await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
	expect(await robotsOf(page)).toBe("index, follow");
	const data = await graphOf(page);
	const post = data.find((item) => item["@type"] === "MedicalClinic");
	expect(post?.name).toBe("Huisartsenpost Sneek");
	expect(post?.telephone).toBeUndefined();
	expect(post?.address).toMatchObject({ addressLocality: "Sneek" });
	// Listed in Súdwest-Fryslân, the municipality the BAG puts its point in.
	await page.goto(SNEEK_POSTS);
	await expect(page.getByRole("link", { name: /Huisartsenpost Sneek/ }).first()).toBeVisible();
	// The post named as a hospital of RIVM's list, at its door, is that hospital: no page.
	expect(
		(await request.get("/nl/zorglocatie/proef-medisch-centrum-amsterdam-h9904")).status(),
	).toBe(404);
});

test("the Caribbean Netherlands' pharmacies are not part of the market", async ({ request }) => {
	expect((await request.get("/nl/zorglocatie/botika-voorbeeld-a990000000099")).status()).toBe(404);
	// A key without its kind's letter never reaches the database.
	expect((await request.get("/nl/zorglocatie/voorbeeldapotheek-990000000001")).status()).toBe(404);
});

test("the home is the Netherlands', in Dutch, with Dutch samples and the lists' dates", async ({
	page,
}) => {
	await page.goto("/nl");
	await expect(page.locator("html")).toHaveAttribute("lang", "nl-NL");
	await expect(page.getByText(/Voorbeeld/).first()).toBeVisible();
	// The sample card writes its address the Dutch way, postcode before the town (#354).
	await expect(page.getByText("Voorbeeldstraat 12, 1012 AB Amsterdam").first()).toBeVisible();
	await expect(page.getByText(/Inspectie Gezondheidszorg en Jeugd/).first()).toBeVisible();
	await expect(page.locator("[data-source-dates]")).toContainText("Datum van de bronnen");
});

test("a search for a Dutch place and kind lands on its listing", async ({ request }) => {
	for (const [from, to] of [
		["/nl/zoeken?quoi=apotheek&ou=Amsterdam", AMSTERDAM_PHARMACIES],
		// A locality GeoNames gives the municipality: Hellevoetsluis is in Voorne aan Zee.
		["/nl/zoeken?quoi=apotheek&ou=Hellevoetsluis", "/nl/apotheek/zuid-holland/voorne-aan-zee"],
		// A postcode, as Dutch addresses write it.
		["/nl/zoeken?quoi=apotheek&ou=1012%20AB", AMSTERDAM_PHARMACIES],
		// From another market, in that market's words.
		["/fr/recherche?quoi=pharmacie&ou=Amsterdam", AMSTERDAM_PHARMACIES],
		// The GP out-of-hours posts, by their everyday names, in a town that is no municipality.
		["/nl/zoeken?quoi=huisartsenpost&ou=Sneek", SNEEK_POSTS],
		["/nl/zoeken?quoi=HAP&ou=Sneek", SNEEK_POSTS],
		["/nl/zoeken?quoi=dokterswacht&ou=Sneek", SNEEK_POSTS],
	] as const) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status(), from).toBe(307);
		const location = new URL(response.headers().location ?? "", "http://localhost");
		expect(decodeURIComponent(location.pathname + location.search), from).toBe(to);
	}
});

test("the sitemaps list the Netherlands' pages under /sitemaps/nl", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/nl/");
	const pages = await sitemapOf(request, "nl", "praticiens");
	expect(pages).toContain(`${PHARMACY}<`);
});

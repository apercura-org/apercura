import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The Italian market (/it) against the SYNTHETIC database seeded from packages/etl/fixtures/it
 * (`bun run etl:it --source-dir packages/etl/fixtures/it --offline`): fictitious pharmacies,
 * parapharmacies, hospitals and clinics of the Ministry of Health's lists, placed in ISTAT's
 * regions, provinces and municipalities, never real data.
 */

const PHARMACY = "/it/struttura/farmacia-esempio-f9000001";
const DISPENSARY = "/it/struttura/dispensario-farmaceutico-prova-f9000003";
const PARAPHARMACY = "/it/struttura/parafarmacia-esempio-p900001";
const HOSPITAL = "/it/struttura/ospedale-esempio-s990001";
const CLINIC = "/it/struttura/casa-di-cura-villa-campione-s990003";
const ROMA = "/it/farmacie/roma/roma";
/** Places of the regional lists (#331). */
const CONSULTORIO = "/it/struttura/consultorio-esempio-n980004";
const RSA = "/it/struttura/residenza-esempio-torino-r679001";
const TUSCAN_PHARMACY = "/it/struttura/farmacia-esempio-fiorentina-f9000016";
const LAB = "/it/struttura/laboratorio-analisi-cliniche-c90c992d6e8";

test.use({ locale: "it-IT" });

const PAGES = [
	"/it",
	"/it/farmacie",
	"/it/farmacie/lazio",
	"/it/farmacie/roma",
	ROMA,
	"/it/ospedali/roma/roma",
	"/it/case-di-cura/roma/roma",
	"/it/parafarmacie/milano/milano",
	PHARMACY,
	DISPENSARY,
	PARAPHARMACY,
	HOSPITAL,
	CLINIC,
	"/it/elenco",
	"/it/elenco/lazio",
	"/it/elenco/roma",
	"/it/elenco/roma/roma",
	"/it/cerca?quoi=Esempio",
	"/it/rsa",
	"/it/consultori/torino/torino",
	"/it/laboratori-analisi/cosenza/cosenza",
	CONSULTORIO,
	RSA,
	TUSCAN_PHARMACY,
	LAB,
];

for (const path of PAGES) {
	test(`${path} answers 200 in Italian with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "it-IT");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** The attributions the IODL 2.0 and CC BY 4.0 ask for (adapter `italy.registries`). */
const FARMACIE =
	/Fonte: Ministero della Salute, Farmacie, IODL 2\.0(, aggiornato al \d{1,2} \S+ \d{4})?/;
const ISTAT =
	"Fonte: Istat, Confini delle unità amministrative a fini statistici al 1° gennaio 2026, CC BY 4.0 (centroidi dei comuni calcolati da Apercura)";

test("a pharmacy's page: the place under its own name, Italian formats, no booking, credits", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Farmacia Esempio/);
	await expect(page.getByText("9000001", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Via dell'Esempio, 1", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("00184 Roma", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(FARMACIE).first()).toBeVisible();
	await expect(page.getByText(ISTAT, { exact: false }).first()).toBeVisible();
	// The pharmacists named in the company name, and the owner's VAT number, are never shown.
	for (const hidden of [
		"FITTIZIO MARIO",
		"Fittizio Mario",
		"PROVA ANNA",
		"S.N.C.",
		"99909000001",
	]) {
		await expect(page.getByText(hidden, { exact: false })).toHaveCount(0);
	}
	for (const foreign of ["Carte Vitale", "RPPS", "ameli", "NHS", "Assurance Maladie"]) {
		await expect(page.getByText(foreign, { exact: false })).toHaveCount(0);
	}
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		/\/it\/struttura\/farmacia-esempio-f9000001$/,
	);
	await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);

	const data = await graphOf(page);
	const pharmacy = data.find((item) => item["@type"] === "Pharmacy");
	expect(pharmacy.name).toBe("Farmacia Esempio");
	expect(pharmacy.identifier).toMatchObject({ propertyID: "IT-FARM", value: "9000001" });
	expect(pharmacy.address).toMatchObject({ addressCountry: "IT", postalCode: "00184" });
	// City precision: no point is published for an Italian place.
	expect(pharmacy.geo).toBeUndefined();
	expect(pharmacy.potentialAction).toBeUndefined();
	expect(data.some((item) => ["Person", "IndividualPhysician"].includes(item["@type"]))).toBe(
		false,
	);
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("it-IT");
});

test("a dispensary says what it is, a hospital its type and its beds", async ({ page }) => {
	await page.goto(DISPENSARY);
	await expect(page.getByText("Dispensario farmaceutico", { exact: true })).toBeVisible();
	await expect(page.getByText(/Fregene/).first()).toBeVisible();
	await page.goto(HOSPITAL);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Ospedale Esempio/);
	await expect(page.getByText("Ospedale a gestione diretta", { exact: true })).toBeVisible();
	await expect(
		page.getByText("Acuti (250 posti letto), Riabilitazione (20 posti letto)", { exact: true }),
	).toBeVisible();
	await expect(
		page.getByText(/Fonte: Ministero della Salute, Posti letto per struttura ospedaliera/).first(),
	).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Hospital")).toBe(true);
	await page.goto(CLINIC);
	expect((await graphOf(page)).some((item) => item["@type"] === "Hospital")).toBe(true);
	await page.goto(PARAPHARMACY);
	expect((await graphOf(page)).some((item) => item["@type"] === "MedicalBusiness")).toBe(true);
});

test("a regional list's place: its kind, type, phone and point, and its list credited (#331)", async ({
	page,
}) => {
	await page.goto(CONSULTORIO);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Consultorio Esempio/);
	await expect(page.getByText("Consultorio familiare", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("0461 900004").first()).toBeVisible();
	await expect(
		page
			.getByText(
				/Fonte: Azienda Provinciale per i Servizi Sanitari, Strutture sanitarie pubbliche e accreditate, CC BY 4\.0/,
			)
			.first(),
	).toBeVisible();
	// The staff e-mail Trento's list gives is never read.
	await expect(page.getByText("fittizio.mario", { exact: false })).toHaveCount(0);
	const clinic = (await graphOf(page)).find((item) => item["@type"] === "MedicalClinic");
	expect(clinic.identifier).toMatchObject({ propertyID: "IT-TN", value: "980004" });
	expect(clinic.telephone).toBe("+390461900004");
	await page.goto(RSA);
	await expect(
		page.getByText("Residenza sanitaria assistenziale (RSA)", { exact: true }),
	).toBeVisible();
	await expect(
		page.getByText(/Fonte: Regione Piemonte, Unità Produttive sanitarie private/).first(),
	).toBeVisible();
	// A lab's owner after "Dr." is never printed, nor its operator or certified e-mail.
	await page.goto(LAB);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Laboratorio Analisi Cliniche/);
	for (const hidden of ["Fittizio Mario", "pec.example", "Dr."]) {
		await expect(page.locator("main").getByText(hidden, { exact: false })).toHaveCount(0);
	}
});

test("a ministry's pharmacy takes the phone of Tuscany's list on a strict match only (#331)", async ({
	page,
}) => {
	await page.goto(TUSCAN_PHARMACY);
	await expect(page.getByText("055 1234516").first()).toBeVisible();
	await expect(
		page.getByText(/Fonte: Regione Toscana, Farmacie, CC BY 4\.0/).first(),
	).toBeVisible();
	await expect(page.getByText(FARMACIE).first()).toBeVisible();
	// Another name at the same address: the region's phone is not this pharmacy's.
	await page.goto("/it/struttura/farmacia-prova-f9000017");
	await expect(page.getByText("055 1234517")).toHaveCount(0);
	await expect(page.getByText(/Regione Toscana/)).toHaveCount(0);
});

test("a regional kind is listed by region and found by its everyday name (#331)", async ({
	page,
}) => {
	await page.goto("/it/consultori/torino/torino");
	await expect(page.getByRole("link", { name: /Consultorio Alfa Esempio/ }).first()).toBeVisible();
	await page.goto(`/it/cerca?quoi=${encodeURIComponent("casa di riposo")}&ou=Torino`);
	await expect(page).toHaveURL(/\/it\/rsa\/torino\/torino$/);
	await page.goto("/it/cerca?quoi=SerD");
	await expect(page).toHaveURL(/\/it\/serd$/);
	await page.goto("/it");
	await expect(page.getByRole("link", { name: /^RSA e case di riposo/ }).first()).toBeVisible();
});

test("a hospital name cut at 40 characters reads whole, and its cut slug redirects", async ({
	page,
}) => {
	const response = await page.goto("/it/struttura/fondaz-irccs-ist-fittizio-ospedale-mag-s990012");
	expect(response?.url()).toMatch(
		/\/it\/struttura\/fondazione-irccs-istituto-fittizio-ospedale-maggiore-s990012$/,
	);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/Fondazione IRCCS Istituto Fittizio - Ospedale Maggiore/,
	);
});

test("a place that starts with an a takes ad, not a (#354)", async ({ page }) => {
	// Farmacia Succursale Campione, in Aosta: "farmacia ad Aosta", never "a Aosta".
	const response = await page.goto("/it/struttura/farmacia-f9000015");
	expect(response?.status()).toBe(200);
	await expect(page).toHaveTitle(/ ad Aosta\b/);
	await expect(page).not.toHaveTitle(/ a Aosta\b/);
});

test("a wrong name part redirects to the canonical Italian slug", async ({ page }) => {
	const response = await page.goto("/it/struttura/nome-sbagliato-f9000001");
	expect(response?.url()).toMatch(/\/it\/struttura\/farmacia-esempio-f9000001$/);
	expect((await page.goto("/it/struttura/niente-f1"))?.status()).toBe(404);
	expect((await page.goto("/it/struttura/niente-9000001"))?.status()).toBe(404);
});

test("Italy lists by region, province and municipality", async ({ page }) => {
	await page.goto("/it/farmacie/lazio");
	await expect(page.getByRole("link", { name: /^Roma/ }).first()).toBeVisible();
	await page.goto(ROMA);
	await expect(page.getByRole("link", { name: /Farmacia Esempio/ }).first()).toBeVisible();
	await expect(page.getByText("Carte Vitale", { exact: false })).toHaveCount(0);
});

test("each market lists only its own pages and slugs", async ({ page }) => {
	expect((await page.goto("/fr/farmacie"))?.status()).toBe(404);
	expect((await page.goto("/it/medecin-generaliste"))?.status()).toBe(404);
	expect((await page.goto("/it/lekarna"))?.status()).toBe(404);
	expect((await page.goto("/it/pharmacies"))?.status()).toBe(404);
	expect((await page.goto("/fr/praticien/farmacia-esempio-f9000001"))?.status()).toBe(404);
	expect((await page.goto("/it/struttura/camille-exemple-19999990013"))?.status()).toBe(404);
	expect((await page.goto("/it/struttura/mudr-jana-ukazkova-900001"))?.status()).toBe(404);
	// France in Italian keeps its own pages.
	expect((await page.goto("/fr-it"))?.status()).toBe(200);
	await page.goto("/it/cerca?quoi=Farmacia%20Esempio");
	await expect(page.getByRole("link", { name: /Farmacia Esempio/ }).first()).toBeVisible();
	await page.goto("/fr/recherche?quoi=Farmacia%20Esempio");
	await expect(page.getByRole("link", { name: /^Farmacia Esempio/ })).toHaveCount(0);
});

test("a kind of place in a place goes straight to its Italian listing", async ({ page }) => {
	await page.goto("/it/cerca?quoi=farmacia&ou=Roma");
	await expect(page).toHaveURL(/\/it\/farmacie\/roma\/roma$/);
	await page.goto(`/it/cerca?quoi=${encodeURIComponent("pronto soccorso")}`);
	await expect(page).toHaveURL(/\/it\/ospedali$/);
	await page.goto("/it/cerca?quoi=farmacia&ou=Rome");
	await expect(page).toHaveURL(/\/it\/farmacie\/roma\/roma$/);
	await page.goto("/it/cerca?quoi=dentista");
	await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Farmacia Esempio/ })).toHaveCount(0);
});

test("a pharmacy searched from France goes to Italy's pharmacies in Roma", async ({ page }) => {
	await page.goto("/fr/recherche?quoi=pharmacie&ou=Rome");
	await expect(page).toHaveURL(/\/it\/farmacie\/roma\/roma$/);
	await expect(page.locator("html")).toHaveAttribute("lang", "it-IT");
	await page.goto("/fr/recherche?ou=Italie");
	await expect(page).toHaveURL(/\/it$/);
});

test("the Italian home lists kinds and regions, and joins the homes' hreflang", async ({
	page,
}) => {
	await page.goto("/it");
	await expect(page.getByRole("link", { name: /^Farmacie/ }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /^Lazio/ }).first()).toBeVisible();
	await expect(page.locator('link[rel="alternate"][hreflang="it-IT"]')).toHaveAttribute(
		"href",
		/\/it$/,
	);
	await expect(page.locator('link[rel="alternate"][hreflang="fr-FR"]')).toHaveAttribute(
		"href",
		/\/fr$/,
	);
	await expect(page.getByRole("link", { name: "Français" })).toHaveCount(0);
});

test("the international home lists Italy as open", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("link", { name: /Apercura Italy/ })).toHaveAttribute("href", "/it");
});

test("Italy's sitemaps list its pages at their Italian paths", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/it/pages-0.xml");
	expect(index).toContain("/sitemaps/it/praticiens-0.xml");
	const places = await sitemapOf(request, "it", "praticiens");
	expect(places).toContain(`${PHARMACY}</loc>`);
	expect(places).toContain(`${HOSPITAL}</loc>`);
	expect(places).toContain(`${CONSULTORIO}</loc>`);
	expect(places).toContain(`${RSA}</loc>`);
	expect(places).not.toContain("/praticien/");
	const listings = await sitemapOf(request, "it", "listes");
	expect(listings).toContain(`${ROMA}</loc>`);
	expect(listings).toContain("/it/farmacie/lazio</loc>");
	expect(listings).toContain("/it/consultori/torino/torino</loc>");
	const directory = await sitemapOf(request, "it", "lieux");
	expect(directory).toContain("/it/elenco/roma</loc>");
	const pages = await (await request.get("/sitemaps/it/pages-0.xml")).text();
	expect(pages).toContain("/it/privacy</loc>");
	expect(pages).toContain("/it/accessibilita</loc>");
	expect(pages).not.toContain("/it/pro</loc>");
	const french = await sitemapOf(request, "fr", "praticiens");
	expect(french).not.toContain("/it/");
	const robots = await (await request.get("/robots.txt")).text();
	expect(robots).toContain("Disallow: /it/cerca");
	expect(robots).toContain("Disallow: /fr-it/cerca");
});

test("an Italian place's Open Graph image is found by its marked segment", async ({ request }) => {
	const response = await request.get("/og/praticien/it.farmacia-esempio-f9000001.png");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toBe("image/png");
	expect((await request.get("/og/praticien/farmacia-esempio-f9000001.png")).status()).toBe(404);
});

test("a former Italian address of France moves only on the former host", async ({ request }) => {
	// On apercura.org, `/it` is Italy's: an old link of France in Italian is not redirected.
	const response = await request.get("/it", { maxRedirects: 0 });
	expect(response.status()).toBe(200);
});

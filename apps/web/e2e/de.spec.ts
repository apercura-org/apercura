import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * The German market (/de) against the SYNTHETIC database seeded from packages/etl/fixtures/de
 * (`bun run etl:places --country de --source-dir packages/etl/fixtures/de`, then
 * `bun run etl:de --source-dir packages/etl/fixtures/de --offline`): fictitious hospitals,
 * clinics and pharmacies placed in Destatis's Länder, Kreise and Gemeinden, and made-up
 * practices in OpenStreetMap's format (#376), never real data.
 * Their keys are derived from the fixtures, so the slugs below are stable.
 */

const HOSPITAL = "/de/einrichtung/universitaetsklinikum-beispielstadt-campus-nord-k7f80f63906";
const PSYCHIATRIC =
	"/de/einrichtung/muster-tagesklinik-fuer-psychiatrie-und-psychotherapie-k221594b0e5";
const CHILDRENS = "/de/einrichtung/kinderkrankenhaus-musterhafen-k1b699ea40e";
const REHAB = "/de/einrichtung/rehaklinik-fiktivia-r161d4b92c2";
const PHARMACY_TH = "/de/einrichtung/beispiel-apotheke-th9001";
const PHARMACY_TH_BRANCH = "/de/einrichtung/probe-apotheke-im-zentrum-th9003";
const PHARMACY_BB = "/de/einrichtung/fiktiv-apotheke-am-park-bbef2771a4ae";
const BERLIN_HOSPITALS = "/de/krankenhaeuser/berlin";
// The Länder's care homes, hospices and Berlin's pharmacies (#327).
const CARE_HOME_NW = "/de/einrichtung/seniorenzentrum-beispielhof-pnw393d4613cb";
const CARE_HOME_BE = "/de/einrichtung/pflegewohnheim-am-fiktivpark-pbe509990001";
const CARE_HOME_BB = "/de/einrichtung/pflegeheim-probehaus-pbb83ef216811";
const HOSPICE_BE = "/de/einrichtung/hospiz-musterhaus-hbe469990001";
const HOSPICE_TH = "/de/einrichtung/hospiz-am-musterberg-htha27bbbb96f";
const PHARMACY_BE = "/de/einrichtung/fiktiv-apotheke-am-gendarmenmarkt-bec86a5edf38";
// The practices OpenStreetMap maps (#376), keyed by their object.
const PRACTICE = "/de/einrichtung/dr-med-erika-probefrau-osmn9000000001";
const DENTAL_PRACTICE = "/de/einrichtung/zahnarztpraxis-beispiel-am-park-osmw9000000002";

test.use({ locale: "de-DE" });

const PAGES = [
	"/de",
	"/de/krankenhaeuser",
	BERLIN_HOSPITALS,
	"/de/krankenhaeuser/landkreis-muenchen",
	"/de/krankenhaeuser/landkreis-muenchen/unterhaching",
	"/de/apotheken",
	"/de/apotheken/erfurt",
	"/de/reha-kliniken",
	HOSPITAL,
	PSYCHIATRIC,
	CHILDRENS,
	REHAB,
	PHARMACY_TH,
	PHARMACY_TH_BRANCH,
	PHARMACY_BB,
	"/de/pflegeheime",
	"/de/pflegeheime/koeln",
	"/de/hospize",
	CARE_HOME_NW,
	CARE_HOME_BB,
	HOSPICE_BE,
	PHARMACY_BE,
	PRACTICE,
	DENTAL_PRACTICE,
	"/de/hausarztpraxen",
	"/de/zahnarztpraxen/berlin",
	"/de/verzeichnis",
	"/de/verzeichnis/landkreis-muenchen",
	"/de/verzeichnis/landkreis-muenchen/unterhaching",
];

for (const path of PAGES) {
	test(`${path} answers 200 in German with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "de-DE");
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** The statistical offices' source note (adapter `germany.registries`), word for word. */
const DESTATIS = /© Statistisches Bundesamt \(Destatis\), \d{4}/;

test("a hospital's page: the facility, its departments, German formats, no booking", async ({
	page,
}) => {
	await page.goto(HOSPITAL);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/Universitätsklinikum Beispielstadt – Campus Nord/,
	);
	await expect(page.getByText("k7f80f63906", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Fachabteilungen", { exact: true })).toBeVisible();
	await expect(page.getByText(/Innere Medizin/).first()).toBeVisible();
	await expect(page.getByText(/Umfassende Notfallversorgung/).first()).toBeVisible();
	await expect(page.getByText("Hochschulklinik", { exact: true })).toBeVisible();
	await expect(page.getByText("Öffentlicher Träger", { exact: true })).toBeVisible();
	await expect(page.getByRole("link", { name: /030 / }).first()).toHaveAttribute(
		"href",
		/^tel:\+4930/,
	);
	await expect(page.getByText(/keine Online-Terminbuchung/).first()).toBeVisible();
	await expect(page.getByText(DESTATIS).first()).toBeVisible();
	// The directory describes the 31st of December 2024: the page says so, and gives the import's
	// day as the day it retrieved the data, not the data's date (#287).
	await expect(page.getByText(/Stand 31\. Dezember 2024/).first()).toBeVisible();
	await expect(page.getByText("Abgerufen", { exact: true }).first()).toBeVisible();
	// City precision: the hospital directory publishes no coordinates, so no map pin.
	await expect(page.locator(".maplibregl-map")).toHaveCount(0);
	for (const foreign of ["Carte Vitale", "RPPS", "ameli", "NHS", "Assurance Maladie", "Arzt"]) {
		await expect(page.getByText(foreign, { exact: true })).toHaveCount(0);
	}
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		new RegExp(`${HOSPITAL}$`),
	);
	await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);

	const data = await graphOf(page);
	const hospital = data.find((item) => item["@type"] === "Hospital");
	expect(hospital.name).toBe("Universitätsklinikum Beispielstadt – Campus Nord");
	expect(hospital.identifier).toMatchObject({ propertyID: "DE-KHV", value: "7f80f63906" });
	expect(hospital.address).toMatchObject({ addressCountry: "DE", addressLocality: "Berlin" });
	expect(hospital.geo).toBeUndefined();
	expect(hospital.potentialAction).toBeUndefined();
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("de-DE");
});

test("hospitals are Hospital entities, clinics MedicalClinic, pharmacies Pharmacy", async ({
	page,
}) => {
	await page.goto(PSYCHIATRIC);
	await expect(page.getByText("Psychiatrische Klinik", { exact: true }).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Hospital")).toBe(true);
	await page.goto(CHILDRENS);
	await expect(page.getByText("Kinderklinik", { exact: true }).first()).toBeVisible();
	await page.goto(REHAB);
	await expect(page.getByText("Reha-Klinik", { exact: true }).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "MedicalClinic")).toBe(true);
	await page.goto(PHARMACY_BB);
	expect((await graphOf(page)).some((item) => item["@type"] === "Pharmacy")).toBe(true);
});

test("a Thuringian pharmacy: its kind, its accessibility, its own source", async ({ page }) => {
	await page.goto(PHARMACY_TH_BRANCH);
	await expect(page.getByText("Filialapotheke", { exact: true })).toBeVisible();
	await page.goto("/de/einrichtung/muster-apotheke-am-markt-th9002");
	await expect(page.getByText(/Barrierefrei mit Einschränkung/).first()).toBeVisible();
	await expect(page.getByText("© GDI-Th", { exact: false }).first()).toBeVisible();
	// A pharmacy has no departments.
	await expect(page.getByText("Fachabteilungen", { exact: true })).toHaveCount(0);
});

test("the pharmacies say they cover Thüringen, Brandenburg and Berlin only", async ({ page }) => {
	for (const path of ["/de/apotheken", "/de/apotheken/erfurt"]) {
		await page.goto(path);
		await expect(
			page
				.getByText(/Apotheken werden nur für Thüringen, Brandenburg und Berlin aufgeführt/)
				.first(),
		).toBeVisible();
	}
	await page.goto(BERLIN_HOSPITALS);
	await expect(page.getByText(/nur für Thüringen, Brandenburg und Berlin/)).toHaveCount(0);
});

test("a care home: the facility, its short-term care, its own source, never a person (#327)", async ({
	page,
}) => {
	await page.goto(CARE_HOME_NW);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Seniorenzentrum Beispielhof/);
	await expect(page.getByText("Pflegeheim", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Weitere Angebote", { exact: true })).toBeVisible();
	await expect(page.getByText("Kurzzeitpflege", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Heimfinder NRW/).first()).toBeVisible();
	await expect(page.getByText(/dl-de\/by-2-0/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /0221 / }).first()).toHaveAttribute(
		"href",
		/^tel:\+49221/,
	);
	// A care home has no departments; the list's contact person and e-mail are never shown.
	await expect(page.getByText("Fachabteilungen", { exact: true })).toHaveCount(0);
	const text = (await page.locator("main").textContent()) ?? "";
	expect(text).not.toMatch(/Kontaktperson|example\.test/);
	const data = await graphOf(page);
	const home = data.find((item) => item["@type"] === "MedicalOrganization");
	expect(home?.name).toBe("Seniorenzentrum Beispielhof");
	expect(home?.identifier).toMatchObject({ propertyID: "DE-PFL-NW" });
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	// Brandenburg's list: dated, without the owner's name, at its Gemeinde's centre.
	await page.goto(CARE_HOME_BB);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Pflegeheim Probehaus$/);
	await expect(page.getByText(/Stand 31\. Dezember 2025/).first()).toBeVisible();
	await expect(page.getByText(/Mustermann/)).toHaveCount(0);
	// Berlin's list: keyed by its IK.
	await page.goto(CARE_HOME_BE);
	await expect(page.getByText("509990001", { exact: false }).first()).toBeVisible();
	await expect(page.getByText(/Stand 15\. Januar 2026/).first()).toBeVisible();
});

test("a hospice: stationary or ambulant, its own list's date (#327)", async ({ page }) => {
	await page.goto(HOSPICE_BE);
	await expect(page.getByText("Hospiz", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Stationäres Hospiz", { exact: true })).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "MedicalOrganization")).toBe(true);
	await page.goto(HOSPICE_TH);
	await expect(page.getByText("Stationäres Hospiz", { exact: true })).toBeVisible();
	await expect(page.getByText(/Stand 1\. April 2026/).first()).toBeVisible();
	await expect(page.getByText("© GDI-Th", { exact: false }).first()).toBeVisible();
});

test("Berlin's pharmacies print their list's date: July 2024 (#327)", async ({ page }) => {
	await page.goto(PHARMACY_BE);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/Fiktiv-Apotheke am Gendarmenmarkt/,
	);
	await expect(page.getByText(/Stand 3\. Juli 2024/).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Pharmacy")).toBe(true);
	await page.goto("/de/apotheken/berlin");
	await expect(page.getByText(/Stand 3\. Juli 2024/).first()).toBeVisible();
});

test("the care homes and hospices say which Länder they cover (#327)", async ({ page }) => {
	for (const path of ["/de/pflegeheime", "/de/pflegeheime/koeln"]) {
		await page.goto(path);
		await expect(
			page
				.getByText(
					/Pflegeheime werden nur für Berlin, Brandenburg, Hamburg, Nordrhein-Westfalen und Thüringen aufgeführt/,
				)
				.first(),
		).toBeVisible();
	}
	await page.goto("/de/hospize");
	await expect(
		page.getByText(/Hospize werden nur für Berlin und Thüringen aufgeführt/).first(),
	).toBeVisible();
	// The Thuringian list's care homes date from December 2023: the listing says so.
	await page.goto("/de/pflegeheime/jena");
	await expect(page.getByText(/Stand Dezember 2023/).first()).toBeVisible();
});

test("a kreisfreie Stadt's city page is its Kreis's page", async ({ page }) => {
	const response = await page.goto("/de/krankenhaeuser/berlin/berlin");
	expect(response?.url()).toMatch(/\/de\/krankenhaeuser\/berlin$/);
	await expect(page.getByRole("link", { name: /Campus Süd/ }).first()).toBeVisible();
});

test("a wrong name part redirects to the canonical German slug", async ({ page }) => {
	const response = await page.goto("/de/einrichtung/falscher-name-k7f80f63906");
	expect(response?.url()).toMatch(new RegExp(`${HOSPITAL}$`));
	expect((await page.goto("/de/einrichtung/nichts-x0a1b2c3d4e"))?.status()).toBe(404);
});

test("each market lists only its own pages and slugs", async ({ page }) => {
	expect((await page.goto("/fr/krankenhaeuser"))?.status()).toBe(404);
	expect((await page.goto("/at/krankenhaeuser"))?.status()).toBe(404);
	expect((await page.goto("/fr-de/krankenhaeuser"))?.status()).toBe(404);
	expect((await page.goto("/de/allgemeinmedizin"))?.status()).toBe(404);
	expect((await page.goto("/de/chirurgien-dentiste"))?.status()).toBe(404);
	expect((await page.goto("/de/hospitales"))?.status()).toBe(404);
	expect(
		(
			await page.goto("/at/arzt/universitaetsklinikum-beispielstadt-campus-nord-k7f80f63906")
		)?.status(),
	).toBe(404);
	expect((await page.goto("/de/einrichtung/camille-exemple-19999990013"))?.status()).toBe(404);
	await page.goto("/de/suche?quoi=Universit%C3%A4tsklinikum%20Beispielstadt");
	await expect(page.getByRole("link", { name: /Campus Nord/ }).first()).toBeVisible();
	await page.goto("/at/suche?quoi=Universit%C3%A4tsklinikum%20Beispielstadt");
	await expect(page.getByRole("link", { name: /Campus Nord/ })).toHaveCount(0);
});

test("everyday words go straight to their German listing", async ({ page }) => {
	await page.goto("/de/suche?quoi=Krankenhaus");
	await expect(page).toHaveURL(/\/de\/krankenhaeuser$/);
	await page.goto("/de/suche?quoi=Notaufnahme&ou=Berlin");
	await expect(page).toHaveURL(/\/de\/krankenhaeuser\/berlin$/);
	await page.goto("/de/suche?quoi=Apotheke&ou=Erfurt");
	await expect(page).toHaveURL(/\/de\/apotheken\/erfurt$/);
	// Care homes and hospices (#327).
	await page.goto("/de/suche?quoi=Pflegeheim");
	await expect(page).toHaveURL(/\/de\/pflegeheime$/);
	await page.goto(`/de/suche?quoi=Altenheim&ou=${encodeURIComponent("Köln")}`);
	await expect(page).toHaveURL(/\/de\/pflegeheime\/koeln$/);
	await page.goto("/de/suche?quoi=Seniorenheim&ou=Hamburg");
	await expect(page).toHaveURL(/\/de\/pflegeheime\/hamburg$/);
	await page.goto("/de/suche?quoi=Hospiz");
	await expect(page).toHaveURL(/\/de\/hospize$/);
	// The practices OpenStreetMap maps (#376).
	await page.goto("/de/suche?quoi=Hausarzt");
	await expect(page).toHaveURL(/\/de\/hausarztpraxen$/);
	await page.goto("/de/suche?quoi=Zahnarzt&ou=Berlin");
	await expect(page).toHaveURL(/\/de\/zahnarztpraxen\/berlin$/);
	// What OpenStreetMap's practices leave out is not listed yet, and the search says what is.
	await page.goto("/de/suche?quoi=Hebamme");
	await expect(
		page.getByRole("heading", { name: "„Hebamme“ ist noch nicht im Verzeichnis" }),
	).toBeVisible();
	await expect(
		page.getByText(/Arztpraxen aus OpenStreetMap, noch nicht vollständig/).first(),
	).toBeVisible();
});

test("a practice from OpenStreetMap: its name, field and links, credited, never a person (#376)", async ({
	page,
}) => {
	await page.goto(PRACTICE);
	// A person's name is the practice's: no person, no identifier made of it.
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Dr\. med\. Erika Probefrau/);
	await expect(page.getByText("Hausarztpraxis", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Fachrichtung", { exact: true })).toBeVisible();
	await expect(page.getByText("Allgemeinmedizin", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Fiktivweg 12/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /03641 / }).first()).toHaveAttribute(
		"href",
		/^tel:\+493641/,
	);
	await expect(page.getByRole("link", { name: /praxis-probefrau\.invalid/ })).toHaveAttribute(
		"href",
		"https://www.praxis-probefrau.invalid/",
	);
	// Errors are fixed at the source: the page links its object and its editor.
	await expect(page.getByRole("link", { name: /Auf OpenStreetMap bearbeiten/ })).toHaveAttribute(
		"href",
		"https://www.openstreetmap.org/edit?node=9000000001",
	);
	await expect(page.getByRole("link", { name: /Eintrag ansehen/ })).toHaveAttribute(
		"href",
		"https://www.openstreetmap.org/node/9000000001",
	);
	await expect(page.getByText(/© OpenStreetMap contributors, ODbL/).first()).toBeVisible();
	await expect(page.getByText(/keine Online-Terminbuchung/).first()).toBeVisible();
	expect(await robotsOf(page)).toBe("index, follow");
	const data = await graphOf(page);
	const practice = data.find((item) => item["@type"] === "MedicalClinic");
	expect(practice?.name).toBe("Dr. med. Erika Probefrau");
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	await page.goto(DENTAL_PRACTICE);
	await expect(page.getByText("Zahnarztpraxis", { exact: true }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Auf OpenStreetMap bearbeiten/ })).toHaveAttribute(
		"href",
		"https://www.openstreetmap.org/edit?way=9000000002",
	);
	expect((await graphOf(page)).some((item) => item["@type"] === "Dentist")).toBe(true);
});

test("a postcode search finds the practices OpenStreetMap maps there (#376)", async ({ page }) => {
	await page.goto("/de/suche?ou=07743");
	await expect(page.locator("#results-heading")).toContainText("Jena");
	await expect(
		page.getByRole("link", { name: /Dr\. med\. Erika Probefrau/ }).first(),
	).toBeVisible();
	await page.goto("/de/suche?quoi=Hausarzt&ou=07743");
	await expect(
		page.getByRole("link", { name: /Dr\. med\. Erika Probefrau/ }).first(),
	).toBeVisible();
});

test("the German data page credits OpenStreetMap and offers its practices under the ODbL (#376)", async ({
	page,
	request,
}) => {
	await page.goto("/de/daten");
	await expect(page.getByRole("heading", { name: "Praxen aus OpenStreetMap" })).toBeVisible();
	await expect(page.getByText(/© OpenStreetMap contributors, ODbL/).first()).toBeVisible();
	const download = page.getByRole("link", { name: /Die Praxen aus OpenStreetMap herunterladen/ });
	await expect(download).toHaveAttribute("href", "/exports/de-openstreetmap.csv");
	const response = await request.get("/exports/de-openstreetmap.csv");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toMatch(/^text\/csv/);
	expect(response.headers().link).toMatch(/odbl/);
	const lines = (await response.text()).trim().split("\r\n");
	expect(lines[0]).toBe(
		"osm_type,osm_id,osm_url,name,kind,fields,street,postcode,city,municipality_code,latitude,longitude,phone,website",
	);
	expect(lines).toContain(
		"node,9000000001,https://www.openstreetmap.org/node/9000000001,Dr. med. Erika Probefrau,hausarztpraxen,Allgemeinmedizin,Fiktivweg 12,07743,Jena,16053000,50.9334,11.594,+493641999101,https://www.praxis-probefrau.invalid/",
	);
	// The register's facilities are not OpenStreetMap's: never in the export.
	expect(lines.some((line) => line.includes("Universitätsklinikum"))).toBe(false);
});

test("the German home lists kinds and Kreise, and joins the homes' hreflang", async ({ page }) => {
	await page.goto("/de");
	await expect(page.getByRole("link", { name: /Krankenhäuser/ }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /^Landkreis München/ }).first()).toBeVisible();
	await expect(
		page.getByText(/Apotheken werden für Thüringen, Brandenburg und Berlin aufgeführt/).first(),
	).toBeVisible();
	await expect(page.getByRole("link", { name: /Pflegeheime/ }).first()).toBeVisible();
	await expect(page.locator('link[rel="alternate"][hreflang="de-DE"]')).toHaveAttribute(
		"href",
		/\/de$/,
	);
	await expect(page.locator('link[rel="alternate"][hreflang="de-AT"]')).toHaveAttribute(
		"href",
		/\/at$/,
	);
});

test("France in German stays at /fr-de, Austria at /at", async ({ page }) => {
	const response = await page.goto("/fr-de");
	expect(response?.status()).toBe(200);
	// France's German interface: the language alone, Germany's pages are `de-DE`.
	await expect(page.locator("html")).toHaveAttribute("lang", "de");
	expect(await robotsOf(page)).toBe("noindex, follow");
	await page.goto("/at");
	await expect(page.locator("html")).toHaveAttribute("lang", "de-AT");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Österreich/);
});

test("Germany's sitemaps list its pages at their German paths", async ({ request }) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/de/pages-0.xml");
	expect(index).toContain("/sitemaps/de/praticiens-0.xml");
	const facilities = await sitemapOf(request, "de", "praticiens");
	expect(facilities).toContain(`${HOSPITAL}</loc>`);
	expect(facilities).toContain(`${CARE_HOME_NW}</loc>`);
	expect(facilities).toContain(`${HOSPICE_TH}</loc>`);
	expect(facilities).toContain(`${PRACTICE}</loc>`);
	expect(facilities).not.toContain("/praticien/");
	const listings = await sitemapOf(request, "de", "listes");
	// Potsdam, a kreisfreie Stadt: its Kreis's listing, never a city listing of its own.
	expect(listings).toContain("/de/krankenhaeuser/potsdam</loc>");
	expect(listings).not.toContain("/de/krankenhaeuser/potsdam/potsdam</loc>");
	expect(listings).toContain("/de/pflegeheime/koeln</loc>");
	expect(listings).toContain("/de/hospize/jena</loc>");
	expect(listings).toContain("/de/krankenhaeuser/landkreis-muenchen/garching-b-muenchen</loc>");
	const pages = await (await request.get("/sitemaps/de/pages-0.xml")).text();
	expect(pages).toContain("/de/impressum</loc>");
	expect(pages).toContain("/de/datenschutz</loc>");
	expect(pages).toContain("/de/barrierefreiheit</loc>");
	expect(pages).toContain("/de/daten</loc>");
	expect(pages).not.toContain("/de/pro</loc>");
	const french = await sitemapOf(request, "fr", "praticiens");
	expect(french).not.toContain("/de/");
	const robots = await (await request.get("/robots.txt")).text();
	expect(robots).toContain("Disallow: /de/suche");
});

test("a German facility's Open Graph image is found by its marked segment", async ({ request }) => {
	const response = await request.get("/og/praticien/de.beispiel-apotheke-th9001.png");
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toBe("image/png");
	expect((await request.get("/og/praticien/beispiel-apotheke-th9001.png")).status()).toBe(404);
});

test("the professionals' page describes Germany's claim, never France's procedures", async ({
	page,
}) => {
	const response = await page.goto("/de/pro");
	expect(response?.status()).toBe(200);
	await expect(page.locator("html")).toHaveAttribute("lang", "de-DE");
	await expect(
		page.getByRole("heading", { level: 1, name: "Die Seite Ihrer Einrichtung existiert bereits." }),
	).toBeVisible();
	const text = ((await page.locator("main").textContent()) ?? "").replace(/\s+/g, " ");
	for (const foreign of ["Pro Santé Connect", "RPPS", "e-CPS", "französisch", "Frankreich"]) {
		expect(text, `/de/pro mentions ${foreign}`).not.toContain(foreign);
	}
	// Germany's path: the page's key, a document a person reviews, and no online booking.
	expect(text).toContain("die Kennung am Ende der Adresse der Seite");
	expect(text).toContain("Handelsregister oder Vereinsregister des Trägers");
	expect(text).toContain("Ein Mitglied unseres Teams prüft ihn");
	expect(text).toContain("Eine Online-Terminbuchung bietet Apercura in Deutschland nicht an.");
	await expect(page.getByLabel("Name der Einrichtung")).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);
});

test("France's professionals' page keeps Pro Santé Connect and the RPPS", async ({ page }) => {
	await page.goto("/fr/pro");
	const text = ((await page.locator("main").textContent()) ?? "").replace(/\s+/g, " ");
	expect(text).toContain("Pro Santé Connect");
	expect(text).toContain("RPPS");
	await page.goto("/fr-de/pro");
	expect(await page.locator("main").textContent()).toContain("RPPS-Nummer");
});

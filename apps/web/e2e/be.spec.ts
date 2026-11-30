import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";

/*
 * The Belgian market (/be in Dutch, /be-fr in French) against the SYNTHETIC database seeded from
 * packages/etl/fixtures/be (`bun run etl:places --country be --source-dir packages/etl/fixtures/be`,
 * then `bun run etl:be --source-dir packages/etl/fixtures/be --offline`): fictitious places of care
 * of Flanders' list (the Department of Care's) and Wallonia's (AViQ's), placed in GeoNames'
 * provinces and municipalities, never real data. A Flemish site's key is its facility's CoBRHA
 * number (and a site key where it has several), a Walloon care home's its SPW number, so the slugs
 * below are stable.
 */

const CARE_HOME = "/be/zorglocatie/wzc-voorbeeldhof-v99910";
const CARE_HOME_FR = "/be-fr/etablissement/wzc-voorbeeldhof-v99910";
const LAKEN = "/be/zorglocatie/wzc-voorbeeldhuis-laken-v99908";
const WALLOON_HOME = "/be-fr/etablissement/residence-exemple-des-saules-w162063901";
const WALLOON_HOME_NL = "/be/zorglocatie/residence-exemple-des-saules-w162063901";
const BASTOGNE_HOME = "/be-fr/etablissement/residence-exemple-du-plateau-w182003903";
const HOSPITAL = "/be/zorglocatie/voorbeeldziekenhuis-leuven-v99902";
const MENTAL_HEALTH = "/be/geestelijke-gezondheidszorg/limburg/genk";
const GENT_CARE_HOMES = "/be/woonzorgcentra/oost-vlaanderen/gent";
const LIEGE_CARE_HOMES = "/be-fr/maisons-de-repos/liege/liege";
/** The same listing on the Dutch pages: Liège's province under its Dutch name (#262). */
const LIEGE_CARE_HOMES_NL = "/be/woonzorgcentra/luik/liege";
/** The City of Brussels' care homes, in each language's names. */
const BRUSSELS_CARE_HOMES = {
	"nl-BE": "/be/woonzorgcentra/brussel-hoofdstad/brussel",
	"fr-BE": "/be-fr/maisons-de-repos/bruxelles-capitale/bruxelles",
} as const;

const PAGES: readonly [string, "nl-BE" | "fr-BE"][] = [
	["/be", "nl-BE"],
	["/be-fr", "fr-BE"],
	["/be/woonzorgcentra", "nl-BE"],
	["/be/woonzorgcentra/oost-vlaanderen", "nl-BE"],
	[GENT_CARE_HOMES, "nl-BE"],
	[LIEGE_CARE_HOMES, "fr-BE"],
	[LIEGE_CARE_HOMES_NL, "nl-BE"],
	["/be-fr/maisons-de-repos", "fr-BE"],
	["/be-fr/hopitaux", "fr-BE"],
	[BRUSSELS_CARE_HOMES["fr-BE"], "fr-BE"],
	["/be/ziekenhuizen", "nl-BE"],
	[MENTAL_HEALTH, "nl-BE"],
	[CARE_HOME, "nl-BE"],
	[CARE_HOME_FR, "fr-BE"],
	[LAKEN, "nl-BE"],
	[WALLOON_HOME, "fr-BE"],
	[HOSPITAL, "nl-BE"],
	["/be/overzicht", "nl-BE"],
	["/be-fr/annuaire/hainaut", "fr-BE"],
	["/be/overzicht/henegouwen", "nl-BE"],
	["/be/over", "nl-BE"],
	["/be-fr/a-propos", "fr-BE"],
	["/be/zoeken?quoi=woonzorgcentrum", "nl-BE"],
];

for (const [path, lang] of PAGES) {
	test(`${path} answers 200 in ${lang} with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", lang);
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"],
	);

/** Each source's credit (adapter `belgium.registries`), word for word. */
const FLANDERS = "Bron: VAZG";
const WALLONIA_FR =
	"Établissements pour aînés : AViQ, Direction des Aînés (Service public de Wallonie), via ODWB, CC BY 4.0 ; modifié par Apercura";
const WALLONIA_NL =
	"Établissements pour aînés: AViQ, Direction des Aînés (Waalse Overheidsdienst), via ODWB, CC BY 4.0; bewerkt door Apercura";
const PLACES = "GeoNames, geonames.org (CC BY 4.0)";

/** What the Walloon fixture writes in the columns the import never reads. */
const NEVER_READ = [
	"Testdirecteur Exemple",
	"Testmandataire Exemple",
	"testpersonne@example.invalid",
	"Pouvoir Organisateur Exemple",
	"0999999999",
];

test("a Flemish care home's page: its CoBRHA number, its credits, a map pin, both languages", async ({
	page,
}) => {
	await page.goto(CARE_HOME);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/WZC Voorbeeldhof/);
	await expect(page.getByText("Woonzorgcentrum", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("CoBRHA-nummer", { exact: true })).toBeVisible();
	await expect(page.getByText("VAZG99910", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/Voorbeeldstraat 12/).first()).toBeVisible();
	await expect(page.getByText(/9000 Gent/).first()).toBeVisible();
	await expect(page.getByText(FLANDERS).first()).toBeVisible();
	await expect(page.getByText(PLACES).first()).toBeVisible();
	for (const foreign of ["Carte Vitale", "RPPS", "ameli", "NHS", "KvK", "BIG", "RIVM"]) {
		await expect(page.getByText(foreign, { exact: true })).toHaveCount(0);
	}
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		new RegExp(`${CARE_HOME}$`),
	);
	// The same page in French, each the other's alternate.
	const alternates = page.locator('link[rel="alternate"][hreflang]');
	await expect(alternates).toHaveCount(2);
	await expect(page.locator('link[rel="alternate"][hreflang="fr-BE"]')).toHaveAttribute(
		"href",
		new RegExp(`${CARE_HOME_FR}$`),
	);
	await expect(page.locator('link[rel="alternate"][hreflang="nl-BE"]')).toHaveAttribute(
		"href",
		new RegExp(`${CARE_HOME}$`),
	);

	const data = await graphOf(page);
	const home = data.find((item) => item["@type"] === "MedicalOrganization");
	expect(home.name).toBe("WZC Voorbeeldhof");
	expect(home.identifier).toMatchObject({ propertyID: "BE-VAZG", value: "99910" });
	expect(home.potentialAction).toBeUndefined();
	expect(
		data.some((item) => ["Person", "IndividualPhysician", "Physician"].includes(item["@type"])),
	).toBe(false);
	const pageNode = data.find(
		(item) => item["@type"] === "ProfilePage" || item["@type"] === "WebPage",
	);
	expect(pageNode?.inLanguage).toBe("nl-BE");

	await page.goto(CARE_HOME_FR);
	await expect(page.locator("html")).toHaveAttribute("lang", "fr-BE");
	await expect(page.getByText("Maison de repos", { exact: true }).first()).toBeVisible();
	await expect(page.getByText("Numéro CoBRHA", { exact: true })).toBeVisible();
});

test("a Walloon care home's page: its SPW number, its landline, its credit in each language", async ({
	page,
}) => {
	await page.goto(WALLOON_HOME);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Résidence Exemple des Saules/);
	await expect(page.getByText("Numéro SPW", { exact: true })).toBeVisible();
	await expect(page.getByText("162063901", { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/4000 Liège/).first()).toBeVisible();
	await expect(page.getByText(WALLONIA_FR).first()).toBeVisible();
	await page.goto(WALLOON_HOME_NL);
	await expect(page.getByText(WALLONIA_NL).first()).toBeVisible();
});

test("the Walloon list's directors, representatives and e-mails never reach a page", async ({
	request,
}) => {
	for (const path of [WALLOON_HOME, BASTOGNE_HOME, LIEGE_CARE_HOMES, "/be-fr/maisons-de-repos"]) {
		const html = await (await request.get(path)).text();
		for (const word of NEVER_READ) expect(html, `${path} ${word}`).not.toContain(word);
	}
});

test("a home of a municipality merged in 2025 is placed in today's municipality", async ({
	page,
}) => {
	const response = await page.goto(BASTOGNE_HOME);
	expect(response?.status()).toBe(200);
	await expect(page.getByText(/6600 Bastogne/).first()).toBeVisible();
	await page.goto("/be-fr/maisons-de-repos/luxembourg/bastogne");
	await expect(
		page.getByRole("link", { name: /Résidence Exemple du Plateau/ }).first(),
	).toBeVisible();
});

test("Brussels' municipalities carry both their names; a Flemish home there is listed", async ({
	page,
}) => {
	await page.goto(LAKEN);
	await expect(page.getByText(/1020 Bruxelles \/ Brussel/).first()).toBeVisible();
	for (const path of Object.values(BRUSSELS_CARE_HOMES)) {
		await page.goto(path);
		await expect(page.getByRole("link", { name: /WZC Voorbeeldhuis Laken/ }).first()).toBeVisible();
	}
});

test("a hospital and a mental-health centre read as their kind, a campus after its hospital", async ({
	page,
}) => {
	await page.goto(HOSPITAL);
	await expect(page.getByText("Ziekenhuis", { exact: true }).first()).toBeVisible();
	expect((await graphOf(page)).some((item) => item["@type"] === "Hospital")).toBe(true);
	await page.goto("/be/ziekenhuizen/oost-vlaanderen/gent");
	await expect(
		page.getByRole("link", { name: /AZ Voorbeeld, Campus Proefveld/ }).first(),
	).toBeVisible();
	await page.goto(MENTAL_HEALTH);
	await expect(page.getByRole("link", { name: /CGG Voorbeeldregio/ }).first()).toBeVisible();
});

test("an unknown key, or another market's, never reaches a Belgian page", async ({ request }) => {
	expect((await request.get("/be/zorglocatie/wzc-onbekend-v12345")).status()).toBe(404);
	// A key without its list's letter never reaches the database.
	expect((await request.get("/be/zorglocatie/wzc-voorbeeldhof-99910")).status()).toBe(404);
	expect((await request.get("/be/zorglocatie/voorbeeldapotheek-a990000000001")).status()).toBe(404);
});

test("`/be-nl` is Belgium's Dutch pages, at `/be`", async ({ request }) => {
	const response = await request.get("/be-nl/woonzorgcentra", { maxRedirects: 0 });
	expect(response.status()).toBe(301);
	expect(new URL(response.headers().location ?? "", "http://localhost").pathname).toBe(
		"/be/woonzorgcentra",
	);
	// In the Dutch pages' slugs, in the same hop.
	const liege = await request.get("/be-nl/woonzorgcentra/liege/liege", { maxRedirects: 0 });
	expect(liege.status()).toBe(301);
	expect(new URL(liege.headers().location ?? "", "http://localhost").pathname).toBe(
		LIEGE_CARE_HOMES_NL,
	);
});

test("each language's listings carry its own slugs, linked by hreflang both ways", async ({
	page,
}) => {
	const liege = { "nl-BE": LIEGE_CARE_HOMES_NL, "fr-BE": LIEGE_CARE_HOMES } as const;
	for (const [locale, path] of Object.entries(liege)) {
		expect((await page.goto(path))?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", locale);
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
			"href",
			new RegExp(`${path}$`),
		);
		for (const [other, otherPath] of Object.entries(liege)) {
			await expect(page.locator(`link[rel="alternate"][hreflang="${other}"]`)).toHaveAttribute(
				"href",
				new RegExp(`${otherPath}$`),
			);
		}
	}
	// The French listing's links stay in French slugs: its places, its trail.
	await page.goto("/be-fr/maisons-de-repos");
	await expect(page.locator('main a[href^="/be-fr/woonzorgcentra"]')).toHaveCount(0);
	await expect(page.locator('main a[href="/be-fr/maisons-de-repos/anvers"]').first()).toBeVisible();
	await page.goto(BRUSSELS_CARE_HOMES["fr-BE"]);
	await expect(page.locator('link[rel="alternate"][hreflang="nl-BE"]')).toHaveAttribute(
		"href",
		new RegExp(`${BRUSSELS_CARE_HOMES["nl-BE"]}$`),
	);
});

test("an old URL moves to each language's slugs for good, in one hop", async ({ request }) => {
	const moves: [string, string][] = [
		// The old Dutch slugs under /be-fr.
		["/be-fr/woonzorgcentra", "/be-fr/maisons-de-repos"],
		["/be-fr/woonzorgcentra/liege/liege", LIEGE_CARE_HOMES],
		["/be-fr/woonzorgcentra/antwerpen/antwerpen", "/be-fr/maisons-de-repos/anvers/antwerpen"],
		["/be-fr/ziekenhuizen/oost-vlaanderen/gent", "/be-fr/hopitaux/flandre-orientale/gent"],
		[
			"/be-fr/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
			BRUSSELS_CARE_HOMES["fr-BE"],
		],
		["/be-fr/annuaire/antwerpen", "/be-fr/annuaire/anvers"],
		// A province or Brussels under its French name on the Dutch pages.
		["/be/woonzorgcentra/liege/liege", LIEGE_CARE_HOMES_NL],
		[
			"/be/woonzorgcentra/bruxelles-capitale-brussel-hoofdstad/bruxelles-brussel",
			BRUSSELS_CARE_HOMES["nl-BE"],
		],
		["/be/overzicht/hainaut", "/be/overzicht/henegouwen"],
		["/BE-FR/Woonzorgcentra", "/be-fr/maisons-de-repos"],
	];
	for (const [from, to] of moves) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status(), from).toBe(308);
		expect(new URL(response.headers().location ?? "", "http://localhost").pathname, from).toBe(to);
		expect((await request.get(to, { maxRedirects: 0 })).status(), to).toBe(200);
	}
});

test("the homes are Belgium's, in Dutch and French, with their samples, alternates and sources", async ({
	page,
}) => {
	await page.goto("/be");
	await expect(page.locator("html")).toHaveAttribute("lang", "nl-BE");
	await expect(page.getByText(/Voorbeeld/).first()).toBeVisible();
	await expect(page.getByText(/Departement Zorg/).first()).toBeVisible();
	await expect(page.locator('link[rel="alternate"][hreflang="fr-BE"]')).toHaveAttribute(
		"href",
		/\/be-fr$/,
	);
	await page.goto("/be-fr");
	await expect(page.locator("html")).toHaveAttribute("lang", "fr-BE");
	await expect(page.getByText(/Exemple/).first()).toBeVisible();
	await expect(page.getByText(/AViQ/).first()).toBeVisible();
	// The language menu names both of the market's languages, each the same page.
	const languages = page.getByRole("navigation", { name: "Langue" });
	await languages.locator("summary").click();
	await expect(languages.getByRole("link")).toHaveText(["Nederlands", "Français"]);
	await expect(languages.getByRole("link", { name: "Nederlands" })).toHaveAttribute("href", "/be");
});

test("the about pages say what is not covered yet", async ({ page }) => {
	await page.goto("/be/over");
	await expect(page.getByText(/ziekenhuizen in Brussel en Wallonië/).first()).toBeVisible();
	await page.goto("/be-fr/a-propos");
	await expect(page.getByText(/hôpitaux de Bruxelles et de Wallonie/).first()).toBeVisible();
});

test("a search for a Belgian place and kind lands on its listing, in the visitor's language", async ({
	request,
}) => {
	for (const [from, to] of [
		["/be/zoeken?quoi=woonzorgcentrum&ou=Gent", GENT_CARE_HOMES],
		// A Belgian postcode, on Belgium's pages.
		["/be/zoeken?quoi=woonzorgcentrum&ou=9000", GENT_CARE_HOMES],
		["/be-fr/recherche?quoi=maison%20de%20repos&ou=B-4000", LIEGE_CARE_HOMES],
		// A locality GeoNames gives the municipality: Borgerhout is in Antwerpen.
		["/be/zoeken?quoi=woonzorgcentrum&ou=Borgerhout", "/be/woonzorgcentra/antwerpen/antwerpen"],
		// From another market, in that market's words and language.
		["/fr/recherche?quoi=maison%20de%20repos&ou=Li%C3%A8ge", LIEGE_CARE_HOMES],
		["/nl/zoeken?quoi=ziekenhuis&ou=Gent", "/be/ziekenhuizen/oost-vlaanderen/gent"],
		["/be/zoeken?quoi=woonzorgcentrum&ou=Li%C3%A8ge", LIEGE_CARE_HOMES_NL],
		[
			"/be-fr/recherche?quoi=maison%20de%20repos&ou=Gent",
			"/be-fr/maisons-de-repos/flandre-orientale/gent",
		],
		["/fr/recherche?ou=Belgique", "/be-fr"],
	] as const) {
		const response = await request.get(from, { maxRedirects: 0 });
		expect(response.status(), from).toBe(307);
		const location = new URL(response.headers().location ?? "", "http://localhost");
		expect(decodeURIComponent(location.pathname + location.search), from).toBe(to);
	}
	// Four digits on Austria's pages stay Austria's postcode.
	const austrian = await request.get("/at/suche?quoi=Allgemeinmedizin&ou=9000", {
		maxRedirects: 0,
	});
	expect(austrian.headers().location ?? "").not.toContain("/be");
});

test("a hospital searched in Wallonia says the area is not covered yet", async ({ page }) => {
	await page.goto("/be/zoeken?quoi=ziekenhuis&ou=Li%C3%A8ge");
	await expect(page.getByText(/Liège: nog niet gedekt/).first()).toBeVisible();
	await page.goto("/be-fr/recherche?quoi=h%C3%B4pital&ou=Namur");
	await expect(page.getByText(/Namur/).first()).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);
});

test("the sitemaps list Belgium's pages under /sitemaps/be and /sitemaps/be-fr", async ({
	request,
}) => {
	const index = await (await request.get("/sitemap.xml")).text();
	expect(index).toContain("/sitemaps/be/");
	expect(index).toContain("/sitemaps/be-fr/");
	expect(await (await request.get("/sitemaps/be/praticiens-0.xml")).text()).toContain(
		`${CARE_HOME}<`,
	);
	expect(await (await request.get("/sitemaps/be-fr/praticiens-0.xml")).text()).toContain(
		`${CARE_HOME_FR}<`,
	);
	// Each language's listings and hubs in its own slugs, the old ones never (#262).
	const dutch = await (await request.get("/sitemaps/be/listes-0.xml")).text();
	expect(dutch).toContain(`${LIEGE_CARE_HOMES_NL}<`);
	expect(dutch).toContain(`${BRUSSELS_CARE_HOMES["nl-BE"]}<`);
	expect(dutch).not.toContain("/be/woonzorgcentra/liege");
	const french = await (await request.get("/sitemaps/be-fr/listes-0.xml")).text();
	expect(french).toContain(`${LIEGE_CARE_HOMES}<`);
	expect(french).toContain(`${BRUSSELS_CARE_HOMES["fr-BE"]}<`);
	expect(french).not.toMatch(/\/be-fr\/(woonzorgcentra|ziekenhuizen|thuisverpleging)[/<]/);
	const hubs = await (await request.get("/sitemaps/be-fr/lieux-0.xml")).text();
	expect(hubs).toContain("/be-fr/annuaire/anvers<");
	expect(hubs).not.toContain("/be-fr/annuaire/antwerpen<");
});

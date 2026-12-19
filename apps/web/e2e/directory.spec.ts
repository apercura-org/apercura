import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/*
 * Public directory pages against the SYNTHETIC database seeded from
 * packages/etl/fixtures (fictitious people, RPPS in the 1999999xxxx range).
 */

const OFFICE = "/fr/praticien/camille-exemple-19999990013";
const HOSPITAL = "/fr/praticien/fanny-placebo-19999990088";
const ESTABLISHMENT = "/fr/etablissement/centre-hospitalier-fictif-2a9999001";
const LANDING = "/fr/medecin-generaliste/75-paris";
const SMALL_LANDING = "/fr/cardiologue/75-paris";
/** A self-employed nurse (fixture 18), contracted according to Ameli. */
const NURSE = "/fr/praticien/pauline-soignante-19999990187";
const NURSE_LANDING = "/fr/infirmier/75-paris/paris-15e-arrondissement";
/** A self-employed physiotherapist (fixture 16) whose only phone is Ameli's (#290). */
const PHYSIOTHERAPIST = "/fr/praticien/marc-mouvement-19999990161";
/** A GP the register places nowhere, published at Ameli's practice address (fixture 23, #370). */
const AMELI_ONLY = "/fr/praticien/yves-cartographe-19999990237";
/** A pharmacy of FINESS+ where no practitioner of the register works (#323). */
const PHARMACY = "/fr/etablissement/pharmacie-chrysalide-des-gobelins-759999101";
/** The three fictitious pharmacies of the 13th arrondissement: an indexable listing. */
const PHARMACY_LANDING = "/fr/pharmacie/75-paris/paris-13e-arrondissement";
/** A health centre whose phone and care come from Ameli's list of health centres (#323). */
const HEALTH_CENTRE = "/fr/etablissement/centre-de-sante-chrysalide-759999106";

const PAGES = [
	OFFICE,
	HOSPITAL,
	"/fr-en/practitioner/camille-exemple-19999990013",
	ESTABLISHMENT,
	LANDING,
	`${LANDING}/2`,
	"/fr/medecin-generaliste",
	"/fr/orthodontiste/69-rhone/lyon-3e-arrondissement",
	"/fr/annuaire",
	"/fr/annuaire/75-paris",
	"/fr/annuaire/69-rhone/lyon",
	NURSE,
	NURSE_LANDING,
	AMELI_ONLY,
	PHARMACY,
	PHARMACY_LANDING,
	"/fr/pharmacie",
	HEALTH_CENTRE,
];

for (const path of PAGES) {
	test(`${path} answers 200 with no axe violations`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

const robotsOf = async (page: import("@playwright/test").Page) =>
	page.locator('meta[name="robots"]').getAttribute("content");

test("an office practitioner page: header, call action, JSON-LD and indexing", async ({ page }) => {
	await page.goto(OFFICE);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Camille Exemple/);
	await expect(page.getByText("RPPS", { exact: true }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /^Appeler le / })).toHaveAttribute("href", /^tel:\+/);
	await expect(page.getByText(/pas encore ouverte/)).toBeVisible();
	await expect(page.getByRole("link", { name: "Revendiquer cette page" })).toHaveAttribute(
		"href",
		"/fr/pro/revendiquer?rpps=19999990013",
	);
	expect(await robotsOf(page)).toBe("index, follow");
	const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
	// One @graph per page (seo.spec.ts checks the server HTML in detail).
	const data = jsonLd.flatMap((text) => JSON.parse(text)["@graph"]);
	const person = data.find((item) => item["@type"] === "IndividualPhysician");
	expect(person.identifier).toEqual({
		"@type": "PropertyValue",
		propertyID: "RPPS",
		value: "19999990013",
	});
	expect(data.some((item) => item["@type"] === "BreadcrumbList")).toBe(true);
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		/\/praticien\/camille-exemple-19999990013$/,
	);
});

test("a nurse's page states the agreement without a sector or OPTAM", async ({ page }) => {
	await page.goto(OFFICE);
	await expect(page.getByText("Secteur de conventionnement", { exact: true })).toBeVisible();
	await expect(page.getByText("Conventionné secteur 1", { exact: true })).toBeVisible();

	await page.goto(NURSE);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Pauline Soignante/);
	const fees = page.getByRole("region", { name: "Honoraires et Assurance Maladie" });
	await expect(fees.getByText("Conventionnement", { exact: true })).toBeVisible();
	await expect(fees.getByText("Conventionné", { exact: true })).toBeVisible();
	await expect(fees.getByText(/secteur/i)).toHaveCount(0);
	await expect(fees.getByText(/OPTAM/)).toHaveCount(0);
	const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
	const data = jsonLd.flatMap((text) => JSON.parse(text)["@graph"]);
	const person = data.find((item) => item["@type"] === "Person");
	expect(person.hasOccupation.occupationalCategory).toMatchObject({
		"@type": "CategoryCode",
		codeValue: "2221",
	});
	// The practitioner's own card first, the profession's image as the fallback.
	const images = page.locator('meta[property="og:image"]');
	await expect(images.first()).toHaveAttribute(
		"content",
		/\/og\/praticien\/pauline-soignante-\d+\.png$/,
	);
	await expect(images.nth(1)).toHaveAttribute("content", /\/og\/infirmier\.png$/);

	await page.goto(NURSE_LANDING);
	await expect(page.getByRole("link", { name: "Pauline Soignante" })).toBeVisible();
	await expect(
		page
			.getByRole("list", { name: /praticien/ })
			.getByText(/^Conventionnement : /)
			.first(),
	).toBeVisible();
	await expect(page.locator("main").getByText(/secteur/i)).toHaveCount(0);
});

test("a physiotherapist's page shows Ameli's phone where the register has none, and says so (#290)", async ({
	page,
}) => {
	await page.goto(PHYSIOTHERAPIST);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Marc Mouvement/);
	await expect(page.locator('a[href="tel:+33199000116"]').first()).toBeVisible();
	await expect(
		page.getByText(
			"Téléphone : annuaire santé de l’Assurance Maladie, faute de numéro au registre",
		),
	).toBeVisible();
	// A practice whose phone is the register's names no other source for it.
	await page.goto(OFFICE);
	await expect(page.getByText(/faute de numéro au registre/)).toHaveCount(0);
});

test("a practitioner the register places nowhere has a page at Ameli's address, and it says so (#370)", async ({
	page,
}) => {
	await page.goto(AMELI_ONLY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Yves Cartographe/);
	await expect(page.locator("main").getByText("104 Rue de Saint Fiacre").first()).toBeVisible();
	await expect(page.locator('a[href="tel:+33199000120"]').first()).toBeVisible();
	await expect(
		page.getByText(
			/Adresse : annuaire santé de l’Assurance Maladie, faute d’adresse au registre ; le professionnel peut la corriger en revendiquant cette page, ou en demander le retrait/,
		),
	).toBeVisible();
	await expect(page.getByText(/faute de numéro au registre/)).toBeVisible();
	await expect(page.getByRole("link", { name: "Demander le retrait de cette page" })).toBeVisible();
	expect(await robotsOf(page)).toBe("index, follow");
	// Listed with the GPs of his commune, and found by name.
	await page.goto("/fr/medecin-generaliste/69-rhone/lyon-3e-arrondissement");
	await expect(page.getByRole("link", { name: /Yves Cartographe/ }).first()).toBeVisible();
	await page.goto("/fr/recherche?quoi=Cartographe");
	const result = page.getByRole("list", { name: "1 résultat" }).getByRole("listitem");
	await expect(result.getByRole("link", { name: "Dr Yves Cartographe" })).toBeVisible();
	await expect(
		result.getByText("104 Rue de Saint Fiacre, 69003 Lyon 3e Arrondissement"),
	).toBeVisible();
	await expect(result.getByRole("link", { name: "Appeler le 01 99 00 01 20" })).toBeVisible();
	// Two namesakes the register places nowhere: Ameli's row could be either's, so neither has a
	// page. A registry page names no address source of Ameli's.
	expect((await page.request.get("/fr/praticien/zoe-homonyme-19999990245")).status()).toBe(404);
	await page.goto(OFFICE);
	await expect(page.getByText(/faute d’adresse au registre/)).toHaveCount(0);
});

test("a hospital practitioner is reached through the establishment page", async ({ page }) => {
	await page.goto(HOSPITAL);
	const link = page.getByRole("link", { name: /^Contacter / });
	await expect(link).toHaveAttribute("href", ESTABLISHMENT);
	await link.click();
	await expect(page).toHaveURL(new RegExp(`${ESTABLISHMENT}$`));
	await expect(page.getByRole("link", { name: /Fanny Placebo/ })).toBeVisible();
});

test("a pharmacy without any practitioner has its own indexed page, typed Pharmacy (#323)", async ({
	page,
}) => {
	await page.goto(PHARMACY);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Pharmacie Chrysalide des Gobelins",
	);
	await expect(page.getByText("Pharmacie", { exact: true }).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /^Appeler le / })).toHaveAttribute(
		"href",
		"tel:+33199000101",
	);
	// No practitioner works there: no list of practitioners.
	await expect(page.locator("#practitioners-heading")).toHaveCount(0);
	expect(await robotsOf(page)).toBe("index, follow");
	const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
	const data = jsonLd.flatMap((text) => JSON.parse(text)["@graph"]);
	const pharmacy = data.find((item) => item["@type"] === "Pharmacy");
	expect(pharmacy.identifier).toEqual({
		"@type": "PropertyValue",
		propertyID: "FINESS",
		value: "759999101",
	});
	const description = await page.locator('meta[name="description"]').getAttribute("content");
	expect(description?.length).toBeLessThanOrEqual(155);
});

test("a health centre shows Ameli's phone and the care it offers (#323)", async ({ page }) => {
	await page.goto(HEALTH_CENTRE);
	await expect(page.getByRole("link", { name: /^Appeler le / })).toHaveAttribute(
		"href",
		"tel:+33199000109",
	);
	await expect(page.getByText("Soins proposés")).toBeVisible();
	await expect(page.getByText(/Médecin généraliste/)).toBeVisible();
	await expect(page.getByText(/Assurance Maladie/).first()).toBeVisible();
});

test("an existing establishment page keeps its URL and its practitioners, under its kind (#323)", async ({
	page,
}) => {
	await page.goto(ESTABLISHMENT);
	await expect(page.getByText("Hôpital", { exact: true }).first()).toBeVisible();
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		"href",
		new RegExp(`${ESTABLISHMENT}$`),
	);
	await expect(page.locator("#practitioners-heading")).toBeVisible();
});

test("the pharmacies are listed by place, each linking to its establishment page (#323)", async ({
	page,
}) => {
	await page.goto(PHARMACY_LANDING);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Pharmacie à Paris 13e/);
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.getByText(/3 établissements/).first()).toBeVisible();
	await expect(
		page.getByRole("link", { name: "Pharmacie Chrysalide des Gobelins" }),
	).toHaveAttribute("href", PHARMACY);
	// No fees for a pharmacy: the listing counts establishments only.
	await expect(page.getByText(/Carte Vitale/)).toHaveCount(0);
});

test("English pages exist but are never indexed", async ({ page }) => {
	await page.goto("/fr-en/practitioner/camille-exemple-19999990013");
	expect(await robotsOf(page)).toBe("noindex, follow");
});

test.describe("status codes", () => {
	test("a wrong name part redirects (308) to the canonical page", async ({ request }) => {
		const response = await request.get("/fr/praticien/autre-nom-19999990013", { maxRedirects: 0 });
		expect(response.status()).toBe(308);
		expect(response.headers().location).toMatch(/\/praticien\/camille-exemple-19999990013$/);
	});

	for (const [label, path] of [
		["a bad Luhn check", "/fr/praticien/camille-exemple-19999990014"],
		["an unknown RPPS", "/fr/praticien/inconnu-10000000009"],
		["a locum without a place", "/fr/praticien/gaspard-remplacant-19999990096"],
		["a reserved first segment", "/fr/praticien"],
		["an unknown listing", "/fr/inconnu/75-paris"],
		["an empty listing", "/fr/cardiologue/13-bouches-du-rhone"],
		["a page past the end", `${LANDING}/99`],
	] as const) {
		test(`${label} answers 404`, async ({ request }) => {
			expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(404);
		});
	}

	test("page 1 and the Paris city redirect to the canonical listing", async ({ request }) => {
		for (const path of [`${LANDING}/1`, `${LANDING}/paris`]) {
			const response = await request.get(path, { maxRedirects: 0 });
			expect(response.status()).toBe(308);
			expect(response.headers().location).toMatch(new RegExp(`${LANDING}$`));
		}
	});
});

test("listings below three practitioners are noindex,follow", async ({ page }) => {
	await page.goto(SMALL_LANDING);
	expect(await robotsOf(page)).toBe("noindex, follow");
	await page.goto(LANDING);
	expect(await robotsOf(page)).toBe("index, follow");
	await expect(page.getByRole("navigation", { name: "Pages de la liste" })).toBeVisible();
});

test("the sitemap index lists chunks of indexable canonical URLs", async ({ request }) => {
	const index = await request.get("/sitemap.xml");
	expect(index.status()).toBe(200);
	const xml = await index.text();
	expect(xml).toContain("<sitemapindex");
	expect(xml).not.toContain("changefreq");
	const chunk = /<loc>[^<]*(\/sitemaps\/fr\/praticiens-\d+\.xml)<\/loc>/.exec(xml)?.[1];
	expect(chunk).toBeTruthy();
	const urls = await (await request.get(chunk as string)).text();
	expect(urls).toContain("/fr/praticien/camille-exemple-19999990013</loc>");
	expect(urls).not.toContain("gaspard-remplacant");
	expect(urls).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});

test("robots.txt disallows search and the API, never directory pages", async ({ request }) => {
	const body = await (await request.get("/robots.txt")).text();
	expect(body).toContain("Disallow: /fr/recherche");
	expect(body).toContain("Disallow: /api/");
	expect(body).not.toMatch(/Disallow: \/(?:fr\/)?praticien/);
	expect(body).not.toMatch(/^Disallow: \/$/m);
	expect(body).toMatch(/Sitemap: .*\/sitemap\.xml/);
});

test("one Open Graph image per profession", async ({ request }) => {
	for (const image of ["medecin", "infirmier"]) {
		const response = await request.get(`/og/${image}.png`);
		expect(response.status()).toBe(200);
		expect(response.headers()["content-type"]).toBe("image/png");
	}
});

test("search results offer the next step and stay in the searched place", async ({ page }) => {
	await page.goto("/fr/recherche?quoi=Essai&ou=75015");
	const results = page.getByRole("list", { name: "Résultats" });
	await expect(results).toBeVisible();
	const calls = results.getByRole("link", { name: /^Appeler le / });
	expect(await calls.count()).toBeGreaterThan(0);
	await expect(calls.first()).toHaveAttribute("href", /^tel:\+/);
	await expect(results.getByText(/^Exerce hors (de |d’|du |des )/)).toHaveCount(0);
});

test.describe("on a phone", () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test("/fr/donnees never scrolls sideways", async ({ page }) => {
		await page.goto("/fr/donnees");
		const width = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(width).toBeLessThanOrEqual(390);
	});
});

test("the home page's register figures come from the directory, nurses included", async ({
	page,
}) => {
	const sql = testDb();
	let importedAt: string;
	try {
		const [run] = await sql<{ importedAt: string }[]>`
			SELECT to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "importedAt"
			FROM directory.etl_runs
			WHERE source = 'fr' AND status = 'succeeded' AND finished_at IS NOT NULL
			ORDER BY id DESC LIMIT 1
		`;
		if (!run) throw new Error("The synthetic fixtures are not imported");
		importedAt = run.importedAt;
	} finally {
		await sql.end();
	}
	await page.goto("/fr");
	const figures = page.getByRole("region", { name: "Construit à partir du registre national" });
	const value = async (label: string) => {
		const text = await figures
			.locator("dt", { hasText: new RegExp(`^${label}$`) })
			.locator("xpath=following-sibling::dd")
			.textContent();
		return Number((text ?? "").replace(/\D/g, ""));
	};
	// One row per imported profession, in the figures' order (#290, then the paramedical import), each counted.
	const labels = await figures.locator("dt").allTextContents();
	expect(labels).toEqual([
		"Médecins",
		"Chirurgiens-dentistes",
		"Sages-femmes",
		"Infirmiers libéraux",
		"Masseurs-kinésithérapeutes libéraux",
		"Pédicures-podologues libéraux",
		"Orthophonistes libéraux",
		"Orthoptistes libéraux",
		"Podo-orthésistes libéraux",
		"Ergothérapeutes libéraux",
		"Diététiciens libéraux",
		"Psychomotriciens libéraux",
		"Psychologues libéraux",
		"Ostéopathes libéraux",
		"Psychothérapeutes libéraux",
		"Chiropracteurs libéraux",
		"Total des fiches",
		"Dont fiches avec une adresse d’exercice publique",
	]);
	const counts = await Promise.all(labels.slice(0, -2).map((label) => value(label)));
	// The fixtures' doctors, dentists, midwives, nurses and physiotherapists have public pages.
	for (const count of counts.slice(0, 5)) expect(count).toBeGreaterThan(0);
	// The total is the hero's count of pages, whatever the fixtures hold or other tests changed;
	// the professions add up to at most it, and the pages with an address are a share of it.
	const total = await value("Total des fiches");
	const lead = await page
		.getByText(/fiches, gratuites pour tous\./)
		.first()
		.textContent();
	expect(Number((lead ?? "").split("fiches")[0]?.replace(/\D/g, ""))).toBe(total);
	expect(counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(total);
	const withAddress = await value("Dont fiches avec une adresse d’exercice publique");
	expect(withAddress).toBeGreaterThan(0);
	expect(withAddress).toBeLessThanOrEqual(total);
	// Dated with the last import, not a frozen snapshot.
	await expect(figures.locator(`time[datetime="${importedAt}"]`)).toBeVisible();
});

test.describe("the specialty hub (#211)", () => {
	test.use({ javaScriptEnabled: false });

	test("opens on the hero band, its search scoped to the specialty, without JavaScript", async ({
		page,
	}) => {
		await page.goto("/fr/medecin-generaliste");
		const hero = page.locator("main .surface-hero");
		await expect(hero.getByRole("heading", { level: 1 })).toHaveText(
			"Médecin généraliste en France",
		);
		await expect(hero.getByRole("navigation", { name: "Vous êtes ici" })).toBeVisible();
		// Only "Où ?": the specialty is sent as `quoi` by the plain GET form.
		const form = hero.locator("search form");
		await expect(form.getByRole("searchbox")).toHaveCount(1);
		await expect(form.locator('input[type="hidden"][name="quoi"]')).toHaveValue(
			"Médecin généraliste",
		);
		await form.locator('input[name="ou"]').fill("Paris");
		await form.getByRole("button", { name: "Chercher" }).click();
		await expect(page).toHaveURL(/\/fr\/medecin-generaliste\/75-paris$/);
	});

	test("lists its departments as tiles closed by the directory, and the other specialties", async ({
		page,
	}) => {
		await page.goto("/fr/medecin-generaliste");
		const departments = page.locator('section[aria-labelledby="departments-heading"]');
		await expect(departments.getByRole("link", { name: /^Paris \(75\)/ })).toHaveAttribute(
			"href",
			"/fr/medecin-generaliste/75-paris",
		);
		await expect(
			departments.getByRole("link", { name: "Parcourir l’annuaire par lieu" }),
		).toHaveAttribute("href", "/fr/annuaire");
		const others = page.locator('section[aria-labelledby="other-listings-heading"]');
		await expect(others.getByRole("link", { name: "Chirurgien-dentiste" })).toHaveAttribute(
			"href",
			"/fr/chirurgien-dentiste",
		);
		await expect(others.getByRole("link", { name: "Médecin généraliste" })).toHaveCount(0);
	});
});

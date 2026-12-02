import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";

/*
 * One domain for every market (docs/adr/0002-multi-country.md, section 2): the
 * international home at the root, France under `/fr`, and the former French
 * domain (apercura.fr, listed in LEGACY_HOSTS by playwright.config.ts)
 * redirecting every URL to the same page on APP_URL. Behind the trusted proxy
 * of the test server, X-Forwarded-Host names the host the visitor typed.
 */

test.describe("the international home", () => {
	test("is in English, lists the open markets and the other countries as plain text", async ({
		page,
	}) => {
		const response = await page.goto("/");
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "en");
		await expect(page.locator("main h1")).toHaveCount(1);

		const countries = page.getByRole("region", { name: "Choose a country" });
		const france = countries.getByRole("link", { name: "Apercura France" });
		await expect(france).toHaveAttribute("href", "/fr");
		await expect(france).toHaveAttribute("hreflang", "fr-FR");
		const uk = countries.getByRole("link", { name: "Apercura United Kingdom" });
		await expect(uk).toHaveAttribute("href", "/gb");
		await expect(uk).toHaveAttribute("hreflang", "en-GB");
		const czechia = countries.getByRole("link", { name: "Apercura Czechia" });
		await expect(czechia).toHaveAttribute("href", "/cz");
		await expect(czechia).toHaveAttribute("hreflang", "cs-CZ");
		const spain = countries.getByRole("link", { name: "Apercura Spain" });
		await expect(spain).toHaveAttribute("href", "/es");
		await expect(spain).toHaveAttribute("hreflang", "es-ES");
		const italy = countries.getByRole("link", { name: "Apercura Italy" });
		await expect(italy).toHaveAttribute("href", "/it");
		await expect(italy).toHaveAttribute("hreflang", "it-IT");
		const germany = countries.getByRole("link", { name: "Apercura Germany" });
		await expect(germany).toHaveAttribute("href", "/de");
		await expect(germany).toHaveAttribute("hreflang", "de-DE");
		const poland = countries.getByRole("link", { name: "Apercura Poland" });
		await expect(poland).toHaveAttribute("href", "/pl");
		await expect(poland).toHaveAttribute("hreflang", "pl-PL");
		const finland = countries.getByRole("link", { name: "Apercura Finland" });
		await expect(finland).toHaveAttribute("href", "/fi");
		await expect(finland).toHaveAttribute("hreflang", "fi-FI");
		const lithuania = countries.getByRole("link", { name: "Apercura Lithuania" });
		await expect(lithuania).toHaveAttribute("href", "/lt");
		await expect(lithuania).toHaveAttribute("hreflang", "lt-LT");
		const malta = countries.getByRole("link", { name: "Apercura Malta" });
		await expect(malta).toHaveAttribute("href", "/mt");
		await expect(malta).toHaveAttribute("hreflang", "en-MT");
		// The Netherlands, open in Dutch at /nl.
		const netherlands = countries.getByRole("link", { name: "Apercura Netherlands" });
		await expect(netherlands).toHaveAttribute("href", "/nl");
		await expect(netherlands).toHaveAttribute("hreflang", "nl-NL");
		// Belgium, open in Dutch at /be, and in French beside it.
		const belgium = countries.getByRole("link", { name: "Apercura Belgium" });
		await expect(belgium).toHaveAttribute("href", "/be");
		await expect(belgium).toHaveAttribute("hreflang", "nl-BE");
		await expect(countries.locator('a[href="/be-fr"]')).toHaveText("Français");
		// Slovakia, open in Slovak at /sk (two of its eight regions).
		const slovakia = countries.getByRole("link", { name: "Apercura Slovakia" });
		await expect(slovakia).toHaveAttribute("href", "/sk");
		await expect(slovakia).toHaveAttribute("hreflang", "sk-SK");
		// Switzerland, open in German at /ch, and in French and Italian beside it.
		const switzerland = countries.getByRole("link", { name: "Apercura Switzerland" });
		await expect(switzerland).toHaveAttribute("href", "/ch");
		await expect(switzerland).toHaveAttribute("hreflang", "de-CH");
		const estonia = countries.getByRole("link", { name: "Apercura Estonia" });
		await expect(estonia).toHaveAttribute("href", "/ee");
		await expect(estonia).toHaveAttribute("hreflang", "et-EE");
		const norway = countries.getByRole("link", { name: "Apercura Norway" });
		await expect(norway).toHaveAttribute("href", "/no");
		await expect(norway).toHaveAttribute("hreflang", "nb-NO");
		// Ireland, open in English at /ie.
		const ireland = countries.getByRole("link", { name: "Apercura Ireland" });
		await expect(ireland).toHaveAttribute("href", "/ie");
		await expect(ireland).toHaveAttribute("hreflang", "en-IE");
		// Slovenia, open in Slovenian at /si.
		const slovenia = countries.getByRole("link", { name: "Apercura Slovenia" });
		await expect(slovenia).toHaveAttribute("href", "/si");
		await expect(slovenia).toHaveAttribute("hreflang", "sl-SI");
		// Croatia, open in Croatian at /hr.
		const croatia = countries.getByRole("link", { name: "Apercura Croatia" });
		await expect(croatia).toHaveAttribute("href", "/hr");
		await expect(croatia).toHaveAttribute("hreflang", "hr-HR");
		const cyprus = countries.getByRole("link", { name: "Apercura Cyprus" });
		await expect(cyprus).toHaveAttribute("href", "/cy");
		await expect(cyprus).toHaveAttribute("hreflang", "el-CY");
		const latvia = countries.getByRole("link", { name: "Apercura Latvia" });
		await expect(latvia).toHaveAttribute("href", "/lv");
		await expect(latvia).toHaveAttribute("hreflang", "lv-LV");
		// Sweden, open in Swedish at /se.
		const sweden = countries.getByRole("link", { name: "Apercura Sweden" });
		await expect(sweden).toHaveAttribute("href", "/se");
		await expect(sweden).toHaveAttribute("hreflang", "sv-SE");
		// Denmark, open in Danish at /dk.
		const denmark = countries.getByRole("link", { name: "Apercura Denmark" });
		await expect(denmark).toHaveAttribute("href", "/dk");
		await expect(denmark).toHaveAttribute("hreflang", "da-DK");
		// Iceland, open in Icelandic at /is.
		const iceland = countries.getByRole("link", { name: "Apercura Iceland" });
		await expect(iceland).toHaveAttribute("href", "/is");
		await expect(iceland).toHaveAttribute("hreflang", "is-IS");
		for (const [name, href] of [
			["English", "/fr-en"],
			["Deutsch", "/fr-de"],
			["Español", "/fr-es"],
		] as const) {
			await expect(countries.getByRole("link", { name, exact: true })).toHaveAttribute(
				"href",
				href,
			);
		}
		// France in Italian and Switzerland in Italian both read "Italiano"; Switzerland in French
		// "Français".
		await expect(countries.getByRole("link", { name: "Italiano", exact: true })).toHaveCount(2);
		// France in French is the country's own link; Switzerland and Belgium read "Français".
		await expect(countries.getByRole("link", { name: "Français", exact: true })).toHaveCount(2);
		await expect(countries.locator('a[href="/fr-it"]').filter({ hasText: "Italiano" })).toHaveCount(
			1,
		);
		await expect(countries.locator('a[href="/ch-it"]')).toHaveText("Italiano");
		await expect(countries.locator('a[href="/ch-fr"]')).toHaveText("Français");
		// Every planned country is open now: none is announced as coming.
		await expect(countries.getByText("Coming soon")).toHaveCount(0);

		// The pages about Apercura, in English.
		const more = page.getByRole("region", { name: "Learn more" });
		for (const [name, href] of [
			["About", "/fr-en/about"],
			["Open source", "/fr-en/open-source"],
			["Data and sources", "/fr-en/data"],
			["Legal notice", "/fr-en/legal-notice"],
		] as const) {
			await expect(more.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
		}
		expect(await axeViolations(page)).toEqual([]);
	});

	test("an English browser gets no language suggestion", async ({ browser }) => {
		const context = await browser.newContext({ locale: "en-GB" });
		const page = await context.newPage();
		await page.goto("/");
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.getByRole("banner").getByRole("link")).toHaveCount(1);
		await context.close();
	});

	for (const [locale, label, href] of [
		["fr-FR", "En français : Apercura France", "/fr"],
		["de-DE", "Auf Deutsch: Apercura Frankreich", "/fr-de"],
	] as const) {
		test(`a ${locale} browser is offered the France pages in its language, never redirected`, async ({
			browser,
		}) => {
			const context = await browser.newContext({ locale });
			const page = await context.newPage();
			const response = await page.goto("/");
			expect(response?.status()).toBe(200);
			expect(new URL(page.url()).pathname).toBe("/");
			const suggestion = page.getByRole("banner").getByRole("link", { name: label });
			await expect(suggestion).toHaveAttribute("href", href);
			await expect(suggestion).toHaveAttribute("lang", locale.slice(0, 2));
			expect(await axeViolations(page)).toEqual([]);
			await context.close();
		});
	}

	test("France's footer links back to it", async ({ page }) => {
		await page.goto("/fr");
		await page
			.getByRole("navigation", { name: "À propos d’Apercura" })
			.getByRole("link", { name: "Apercura dans d’autres pays" })
			.click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.locator("html")).toHaveAttribute("lang", "en");
	});
});

test.describe("the former French domain", () => {
	const LEGACY = { "x-forwarded-host": "apercura.fr" };

	for (const [from, to] of [
		["/", "/fr"],
		[
			"/praticien/camille-exemple-19999990013?rdv=1",
			"/fr/praticien/camille-exemple-19999990013?rdv=1",
		],
		["/Praticien/Camille-Exemple-19999990013", "/fr/praticien/camille-exemple-19999990013"],
		["/medecin-generaliste/75-paris/2", "/fr/medecin-generaliste/75-paris/2"],
		["/annuaire/69-rhone/lyon", "/fr/annuaire/69-rhone/lyon"],
		[
			"/etablissement/centre-hospitalier-fictif-2a9999001",
			"/fr/etablissement/centre-hospitalier-fictif-2a9999001",
		],
		["/recherche?quoi=Exemple&ou=Lyon", "/fr/recherche?quoi=Exemple&ou=Lyon"],
		["/mentions-legales", "/fr/mentions-legales"],
		["/pro/connexion?suite=%2Fpro%2Fpage", "/fr/pro/connexion?suite=%2Fpro%2Fpage"],
		["/rdv", "/fr/rdv"],
		["/en", "/fr-en"],
		[
			"/en/practitioner/camille-exemple-19999990013",
			"/fr-en/practitioner/camille-exemple-19999990013",
		],
		["/en/legal-notice", "/fr-en/legal-notice"],
		["/de/impressum", "/fr-de/impressum"],
		["/es/aviso-legal", "/fr-es/aviso-legal"],
		["/it/note-legali", "/fr-it/note-legali"],
		// Already in the current scheme: same path.
		["/fr/annuaire", "/fr/annuaire"],
		// Files crawlers and shared links reach.
		["/robots.txt", "/robots.txt"],
		["/sitemap.xml", "/sitemap.xml"],
		["/sitemaps/praticiens-0.xml", "/sitemaps/fr/praticiens-0.xml"],
		["/og/medecin.png", "/og/medecin.png"],
		["/.well-known/security.txt", "/.well-known/security.txt"],
	] as const) {
		test(`apercura.fr${from} answers 301 to ${to} on APP_URL`, async ({ request, baseURL }) => {
			const response = await request.get(from, { headers: LEGACY, maxRedirects: 0 });
			expect(response.status()).toBe(301);
			const origin = new URL(baseURL ?? "").origin;
			expect(new URL(response.headers().location ?? "", origin).href).toBe(`${origin}${to}`);
		});
	}

	test("a request with a body answers 308, which keeps its method", async ({ request }) => {
		const response = await request.post("/pro/connexion", {
			headers: LEGACY,
			form: { email: "nobody@example.test" },
			maxRedirects: 0,
		});
		expect(response.status()).toBe(308);
		expect(new URL(response.headers().location ?? "", "http://x").pathname).toBe(
			"/fr/pro/connexion",
		);
	});

	test("www.apercura.fr, listed too, redirects the same way", async ({ request }) => {
		const response = await request.get("/", {
			headers: { "x-forwarded-host": "www.apercura.fr" },
			maxRedirects: 0,
		});
		expect(response.status()).toBe(301);
		expect(new URL(response.headers().location ?? "", "http://x").pathname).toBe("/fr");
	});

	test("an unlisted host has its pages redirected, its home to the international one", async ({
		request,
	}) => {
		const headers = { "x-forwarded-host": "apercura.example" };
		const home = await request.get("/", { headers, maxRedirects: 0 });
		expect(home.status()).toBe(301);
		expect(new URL(home.headers().location ?? "", "http://x").pathname).toBe("/");
		const page = await request.get("/annuaire", { headers, maxRedirects: 0 });
		expect(page.status()).toBe(301);
		expect(new URL(page.headers().location ?? "", "http://x").pathname).toBe("/fr/annuaire");
		// Its files are served where they are, as before.
		expect((await request.get("/robots.txt", { headers, maxRedirects: 0 })).status()).toBe(200);
	});
});

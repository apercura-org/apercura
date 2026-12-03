import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { searchField } from "./search-field";

/*
 * Unknown addresses answer a real 404 with the site's own page: in the locale of the URL, with
 * the header, the search and the footer, never indexed. Outside every locale, the root
 * fallback in English.
 */

const LOCALIZED = [
	{
		path: "/fr/cette-page-n-existe-pas",
		title: "Cette page n’existe pas",
		lang: "fr",
		search: "Chercher",
	},
	{
		path: "/fr-en/practitioner/nobody-00000000000",
		title: "This page does not exist",
		lang: "en",
		search: "Search",
	},
	{
		path: "/at/gibt-es-nicht",
		title: "Diese Seite gibt es nicht",
		lang: "de-AT",
		search: "Suchen",
	},
	{ path: "/cz/neexistuje", title: "Tato stránka neexistuje", lang: "cs-CZ", search: "Hledat" },
	{ path: "/pl/nie-istnieje", title: "Ta strona nie istnieje", lang: "pl-PL", search: "Szukaj" },
	{ path: "/fi/ei-ole-olemassa", title: "Tätä sivua ei ole", lang: "fi-FI", search: "Hae" },
	{ path: "/lt/nera-tokio", title: "Tokio puslapio nėra", lang: "lt-LT", search: "Ieškoti" },
	{
		path: "/mt/does-not-exist",
		title: "This page does not exist",
		lang: "en-MT",
		search: "Search",
	},
	{ path: "/es/no-existe", title: "Esta página no existe", lang: "es-ES", search: "Buscar" },
	{ path: "/it/inesistente", title: "Questa pagina non esiste", lang: "it-IT", search: "Ricerca" },
	{
		path: "/de/gibt-es-nicht",
		title: "Diese Seite gibt es nicht",
		lang: "de-DE",
		search: "Suchen",
	},
	// Switzerland, in each of its languages.
	{
		path: "/ch/gibt-es-nicht",
		title: "Diese Seite gibt es nicht",
		lang: "de-CH",
		search: "Suchen",
	},
	{
		path: "/ch-fr/cette-page-n-existe-pas",
		title: "Cette page n’existe pas",
		lang: "fr-CH",
		search: "Chercher",
	},
	{
		path: "/ch-it/inesistente",
		title: "Questa pagina non esiste",
		lang: "it-CH",
		search: "Ricerca",
	},
	{ path: "/ee/ei-ole-olemas", title: "Sellist lehte ei ole", lang: "et-EE", search: "Otsi" },
	{ path: "/no/finnes-ikke", title: "Denne siden finnes ikke", lang: "nb-NO", search: "Søk" },
	{
		path: "/ie/no-such-page",
		title: "This page does not exist",
		lang: "en-IE",
		search: "Search",
	},
	// Slovenia, in Slovenian.
	{ path: "/si/ne-obstaja", title: "Ta stran ne obstaja", lang: "sl-SI", search: "Išči" },
	// Croatia, in Croatian.
	{ path: "/hr/ne-postoji", title: "Ova stranica ne postoji", lang: "hr-HR", search: "Traži" },
	{ path: "/cy/den-yparchei", title: "Η σελίδα δεν υπάρχει", lang: "el-CY", search: "Αναζήτηση" },
	{ path: "/lv/nav-tadas-lapas", title: "Šī lapa nepastāv", lang: "lv-LV", search: "Meklēt" },
	{ path: "/se/finns-inte", title: "Den här sidan finns inte", lang: "sv-SE", search: "Sök" },
	{ path: "/nl/bestaat-niet", title: "Deze pagina bestaat niet", lang: "nl-NL", search: "Zoeken" },
	// Belgium, in Dutch and in French.
	{ path: "/be/bestaat-niet", title: "Deze pagina bestaat niet", lang: "nl-BE", search: "Zoeken" },
	{
		path: "/be-fr/inexistante",
		title: "Cette page n’existe pas",
		lang: "fr-BE",
		search: "Chercher",
	},
	// Denmark, in Danish.
	{ path: "/dk/findes-ikke", title: "Denne side findes ikke", lang: "da-DK", search: "Søg" },
	// Slovakia, in Slovak.
	{ path: "/sk/neexistuje", title: "Táto stránka neexistuje", lang: "sk-SK", search: "Hľadať" },
	// Iceland, in Icelandic.
	{ path: "/is/er-ekki-til", title: "Þessi síða er ekki til", lang: "is-IS", search: "Leita" },
];

for (const { path, title, lang, search } of LOCALIZED) {
	test(`${path} answers 404 with the localized page`, async ({ page }) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(404);
		await expect(page.locator("html")).toHaveAttribute("lang", lang);
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
		await expect(page.getByRole("banner")).toBeVisible();
		await expect(page.getByRole("contentinfo")).toBeVisible();
		await expect(page.getByRole("search")).toBeVisible();
		await expect(page.getByRole("button", { name: search })).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

test("the 404 search submits to the locale's search page", async ({ page }) => {
	await page.goto("/fr/cette-page-n-existe-pas");
	await searchField(page, "quoi").fill("Exemple");
	await page.getByRole("button", { name: "Chercher" }).click();
	await expect(page).toHaveURL(/\/fr\/recherche\?quoi=Exemple/);
});

test("an address outside every locale gets the root 404", async ({ page }) => {
	const response = await page.goto("/missing-page.txt");
	expect(response?.status()).toBe(404);
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page does not exist");
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
	await expect(page.getByRole("link", { name: "France" })).toHaveAttribute("href", "/fr");
	await expect(page.getByRole("link", { name: "Spain" })).toHaveAttribute("href", "/es");
	await expect(page.getByRole("link", { name: "Germany" })).toHaveAttribute("href", "/de");
	await expect(page.getByRole("link", { name: "Switzerland" })).toHaveAttribute("href", "/ch");
	await expect(page.getByRole("link", { name: "Ireland", exact: true })).toHaveAttribute(
		"href",
		"/ie",
	);
	await expect(page.getByRole("link", { name: "Slovenia" })).toHaveAttribute("href", "/si");
	await expect(page.getByRole("link", { name: "Croatia" })).toHaveAttribute("href", "/hr");
	await expect(page.getByRole("link", { name: "Latvia" })).toHaveAttribute("href", "/lv");
	await expect(page.getByRole("link", { name: "Sweden", exact: true })).toHaveAttribute(
		"href",
		"/se",
	);
	await expect(page.getByRole("link", { name: "Netherlands", exact: true })).toHaveAttribute(
		"href",
		"/nl",
	);
	await expect(page.getByRole("link", { name: "Belgium", exact: true })).toHaveAttribute(
		"href",
		"/be",
	);
	await expect(page.getByRole("link", { name: "Denmark", exact: true })).toHaveAttribute(
		"href",
		"/dk",
	);

	await expect(page.getByRole("link", { name: "Slovakia", exact: true })).toHaveAttribute(
		"href",
		"/sk",
	);
	await expect(page.getByRole("link", { name: "Iceland", exact: true })).toHaveAttribute(
		"href",
		"/is",
	);
	expect(await axeViolations(page)).toEqual([]);
});

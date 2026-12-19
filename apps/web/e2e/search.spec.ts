import { expect, test } from "@playwright/test";
import { LOCALE_PREFIXES, LOCALES, marketOf } from "../src/i18n/locales";
import { axeViolations } from "./axe";
import { searchField } from "./search-field";

/*
 * Search over the SYNTHETIC directory imported from packages/etl/fixtures
 * (fictitious people such as Dr Jean-Pierre Fictif, RPPS 19999990021, a GP in
 * Paris 15e, and generated ESSAI* practitioners in every Paris arrondissement).
 */

const FICTIF_RPPS = "19999990021";
const FICTIF_PAGE = new RegExp(`/fr/praticien/jean-pierre-fictif-${FICTIF_RPPS}$`);

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });

	test("a name search lists the practitioner with a link to the page", async ({ page }) => {
		await page.goto("/fr/recherche?quoi=Fictif");
		const results = page.getByRole("list", { name: "1 résultat" });
		await expect(results).toBeVisible();
		const link = results.getByRole("link", { name: /Jean-Pierre Fictif/ });
		await expect(link).toHaveAttribute("href", FICTIF_PAGE);
		await link.click();
		await expect(page).toHaveURL(FICTIF_PAGE);
	});

	test("a name search lists the establishments it names, above the practitioners (#214)", async ({
		page,
	}) => {
		// "Hôpital" need not be in the establishment's name, nor its accent.
		await page.goto("/fr/recherche?quoi=H%C3%B4pital+Fictif&ou=Paris");
		const establishments = page.getByRole("list", { name: "Établissements" });
		await expect(establishments).toBeVisible();
		const link = establishments.getByRole("link", { name: "Hopital Fictif de Test" });
		await expect(link).toHaveAttribute(
			"href",
			/\/fr\/etablissement\/hopital-fictif-de-test-759999001$/,
		);
		await expect(establishments).toContainText("Paris 13e Arrondissement");
		// A place elsewhere has none of them.
		await page.goto("/fr/recherche?quoi=H%C3%B4pital+Fictif&ou=Lyon");
		await expect(page.getByRole("list", { name: "Établissements" })).toHaveCount(0);
	});

	test("the home form submits Qui and Où and lands on results", async ({ page }) => {
		await page.goto("/fr");
		await searchField(page, "quoi").fill("Essai");
		await searchField(page, "ou").fill("75015");
		await page.getByRole("button", { name: "Chercher" }).click();
		await expect(page).toHaveURL(/\/recherche\?quoi=Essai&ou=75015&pays=fr$/);
		await expect(page.getByRole("list", { name: "Résultats" })).toBeVisible();
	});
});

test("a search answers with the durations of its lookups, never with the text searched (#255)", async ({
	request,
}) => {
	const place = "Zzqxville";
	const unknown = await request.get(`/se/sok?quoi=apotek&ou=${place}`, { maxRedirects: 0 });
	expect(unknown.status()).toBe(200);
	const timing = unknown.headers()["server-timing"] ?? "";
	// The place in Sweden, then in the other markets, and the whole decision.
	expect(timing).toMatch(/(^|, )places;dur=\d+\.\d;desc="1"/);
	expect(timing).toMatch(/(^|, )across;dur=\d+\.\d;desc="1"/);
	expect(timing).toMatch(/(^|, )redirect;dur=\d+\.\d;desc="1"/);
	expect(timing.toLowerCase()).not.toContain("zzqx");
	expect(timing).not.toContain("apotek");
	// A redirect carries them too.
	const found = await request.get("/fr/recherche?quoi=dentiste&ou=Glasgow", { maxRedirects: 0 });
	expect(found.status()).toBe(307);
	expect(found.headers()["server-timing"]).toMatch(/(^|, )redirect;dur=\d+\.\d;desc="1"/);
});

test("a specialty and a place redirect (307) to the listing page", async ({ request }) => {
	const response = await request.get(
		`/fr/recherche?quoi=${encodeURIComponent("Médecin généraliste")}&ou=75015`,
		{ maxRedirects: 0 },
	);
	expect(response.status()).toBe(307);
	expect(response.headers().location).toMatch(
		/\/medecin-generaliste\/75-paris\/paris-15e-arrondissement$/,
	);
});

test("everyday words redirect (307) to their listing page, in every interface language", async ({
	request,
}) => {
	for (const [path, listing] of [
		["/fr/recherche?quoi=dentiste&ou=Paris", /\/fr\/chirurgien-dentiste\/75-paris$/],
		["/fr/recherche?quoi=Dentistes&ou=Paris", /\/fr\/chirurgien-dentiste\/75-paris$/],
		[
			`/fr/recherche?quoi=${encodeURIComponent("généraliste")}&ou=75015`,
			/\/fr\/medecin-generaliste\/75-paris\/paris-15e-arrondissement$/,
		],
		[
			`/fr/recherche?quoi=${encodeURIComponent("médecin traitant")}&ou=75015`,
			/\/fr\/medecin-generaliste\/75-paris\/paris-15e-arrondissement$/,
		],
		["/fr-en/search?quoi=dentist&ou=Paris", /\/fr-en\/[^/]+\/75-paris$/],
	] as const) {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(307);
		expect(response.headers().location, path).toMatch(listing);
	}
});

test("a misspelt specialty redirects (307) to its listing page, and is suggested (#215)", async ({
	page,
	request,
}) => {
	for (const typed of ["cardilogue", "kardiologue", "Cardiologe"]) {
		const response = await request.get(`/fr/recherche?quoi=${typed}&ou=Paris`, {
			maxRedirects: 0,
		});
		expect(response.status(), typed).toBe(307);
		expect(response.headers().location, typed).toMatch(/\/fr\/cardiologue\/75-paris$/);
	}
	await page.goto("/fr");
	await searchField(page, "quoi").pressSequentially("cardilogue");
	await expect(
		page.getByRole("group", { name: "Spécialités" }).getByRole("option", { name: "Cardiologue" }),
	).toBeVisible();
	// The text names care: nobody is suggested by a name that merely looks like it.
	await expect(page.getByRole("group", { name: "Professionnels" })).toHaveCount(0);
});

test("a profession France does not list yet says so instead of an empty name search", async ({
	page,
}) => {
	await page.goto(`/fr/recherche?quoi=${encodeURIComponent("opticien")}&ou=Paris`);
	await expect(
		page.getByRole("heading", { name: "« opticien » n’est pas encore dans l’annuaire" }),
	).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Aucun professionnel ne correspond" }),
	).toHaveCount(0);
	// Physiotherapists are listed since #290, osteopaths and psychologists since the paramedical import.
	await page.goto(`/fr/recherche?quoi=${encodeURIComponent("kinésithérapeute")}`);
	await expect(page.getByRole("heading", { name: /pas encore dans l’annuaire/ })).toHaveCount(0);
	await page.goto(`/fr/recherche?quoi=${encodeURIComponent("ostéopathe")}`);
	await expect(page.getByRole("heading", { name: /pas encore dans l’annuaire/ })).toHaveCount(0);
	await page.goto("/fr-en/search?quoi=optician");
	await expect(
		page.getByRole("heading", { name: "“optician” is not in the directory yet" }),
	).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);
});

test("a kind listed only in some regions says the place is not covered yet, not a typo (#220)", async ({
	page,
}) => {
	// Germany lists the pharmacies of Thüringen, Brandenburg and Berlin only; München is in Bayern.
	await page.goto(`/de/suche?quoi=Apotheke&ou=${encodeURIComponent("München")}`);
	await expect(page.getByRole("heading", { name: "Bayern: noch nicht abgedeckt" })).toBeVisible();
	await expect(
		page.getByText(/decken vorerst nur Berlin, Brandenburg und Thüringen ab/),
	).toBeVisible();
	await expect(page.getByText(/Schreibweise/)).toHaveCount(0);
	await expect(page.getByRole("link", { name: "Abgedeckte Gebiete ansehen" })).toHaveAttribute(
		"href",
		"/de/apotheken",
	);
	expect(await axeViolations(page)).toEqual([]);
	// Its care homes, the lists of five Länder (#327): exactly those, never Bayern.
	await page.goto(`/de/suche?quoi=Pflegeheim&ou=${encodeURIComponent("München")}`);
	await expect(page.getByRole("heading", { name: "Bayern: noch nicht abgedeckt" })).toBeVisible();
	await expect(
		page.getByText(
			/decken vorerst nur Berlin, Brandenburg, Hamburg, Nordrhein-Westfalen und Thüringen ab/,
		),
	).toBeVisible();
	await expect(page.getByRole("link", { name: "Abgedeckte Gebiete ansehen" })).toHaveAttribute(
		"href",
		"/de/pflegeheime",
	);
	// Its hospices: Berlin's and Thüringen's.
	await page.goto("/de/suche?quoi=Hospiz&ou=Hamburg");
	await expect(page.getByRole("heading", { name: "Hamburg: noch nicht abgedeckt" })).toBeVisible();
	await expect(page.getByText(/decken vorerst nur Berlin und Thüringen ab/)).toBeVisible();
	// Sweden lists the health centres of Västra Götaland only.
	await page.goto(`/se/sok?quoi=${encodeURIComponent("vårdcentral")}&ou=Stockholm`);
	await expect(
		page.getByRole("heading", { name: "Stockholms län: inte täckt ännu" }),
	).toBeVisible();
	await expect(page.getByText(/Västra Götalands län/)).toBeVisible();
});

test.describe("the search bar over the results (#209)", () => {
	test.use({ viewport: { width: 1280, height: 900 } });

	for (const colorScheme of ["light", "dark"] as const) {
		test(`is one row, stays in view on an opaque ground and never hides the focused result (${colorScheme})`, async ({
			page,
		}) => {
			await page.emulateMedia({ colorScheme });
			await page.goto("/fr/recherche?quoi=Essai");
			const heading = page.getByRole("heading", { level: 2, name: "Plus de 20 résultats" });
			await expect(heading).toBeVisible();
			const search = page.getByRole("search");
			// One row: the two fields and the button share their top edge, 44 px or more each.
			const who = await searchField(page, "quoi").boundingBox();
			const where = await searchField(page, "ou").boundingBox();
			const submit = await search.getByRole("button", { name: "Chercher" }).boundingBox();
			expect(who && where && submit).toBeTruthy();
			if (!who || !where || !submit) return;
			expect(Math.abs(who.y - where.y)).toBeLessThan(2);
			expect(Math.abs(where.y + where.height - (submit.y + submit.height))).toBeLessThan(2);
			expect(Math.min(who.height, where.height, submit.height)).toBeGreaterThanOrEqual(44);

			const bar = page.locator(".sticky-search");
			const ground = await bar.evaluate((element) => getComputedStyle(element).backgroundColor);
			expect(ground).not.toMatch(/^rgba\(.*,\s*0\)$|^transparent$/);
			// Down the list: the bar is still at the top of the window.
			const links = page.getByRole("list", { name: "Plus de 20 résultats" }).getByRole("link");
			await links.last().scrollIntoViewIfNeeded();
			await page.mouse.wheel(0, 400);
			await expect.poll(async () => (await bar.boundingBox())?.y).toBeLessThan(1);
			const barBottom =
				((await bar.boundingBox())?.y ?? 0) + ((await bar.boundingBox())?.height ?? 0);
			// A result reached with the keyboard is scrolled out from under it.
			await links.nth(4).focus();
			const focused = await links.nth(4).boundingBox();
			expect(focused?.y ?? 0).toBeGreaterThanOrEqual(barBottom);
		});
	}
});

test("an RPPS number redirects (307) to the practitioner page", async ({ request }) => {
	const response = await request.get(`/fr/recherche?quoi=${FICTIF_RPPS}`, { maxRedirects: 0 });
	expect(response.status()).toBe(307);
	expect(response.headers().location).toMatch(FICTIF_PAGE);
});

test("an unknown RPPS number says honestly that there is no page", async ({ page }) => {
	await page.goto("/fr/recherche?quoi=19999990022");
	await expect(page.getByRole("heading", { name: /Aucune page publique/ })).toBeVisible();
});

test("“Qui ?” suggests practitioners and opens the chosen page", async ({ page }) => {
	await page.goto("/fr/recherche");
	await searchField(page, "quoi").pressSequentially("Fict");
	const option = page.getByRole("option", { name: /Jean-Pierre Fictif/ });
	await option.click();
	await expect(page).toHaveURL(FICTIF_PAGE);
});

test("“Où ?” suggests places with their department, then hands over to the search", async ({
	page,
}) => {
	await page.goto("/fr-en/search");
	await searchField(page, "ou").pressSequentially("Paris 15");
	await page.getByRole("option", { name: /Paris 15e Arrondissement/ }).click();
	await expect(page.getByRole("combobox", { name: "Where?" })).toHaveValue(
		"Paris 15e Arrondissement (75)",
	);
	await expect(page.getByRole("button", { name: "Search", exact: true })).toBeFocused();
});

test.describe("suggestions lead straight to a page (#209)", () => {
	test("a specialty goes to its hub on Enter, without a place", async ({ page }) => {
		await page.goto("/fr");
		await searchField(page, "quoi").pressSequentially("dentiste");
		const specialties = page.getByRole("group", { name: "Spécialités" });
		await expect(specialties.getByRole("option", { name: "Chirurgien-dentiste" })).toBeVisible();
		// The matched part of the label is printed in bold.
		await expect(specialties.locator("mark").first()).toHaveText("dentiste");
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/\/fr\/chirurgien-dentiste$/);
	});

	test("a specialty goes to its listing page when a place is chosen", async ({ page }) => {
		await page.goto("/fr");
		await searchField(page, "ou").pressSequentially("Paris 15");
		await page.getByRole("option", { name: /Paris 15e Arrondissement/ }).click();
		await searchField(page, "quoi").pressSequentially("généraliste");
		await page
			.getByRole("group", { name: "Spécialités" })
			.getByRole("option", { name: "Médecin généraliste" })
			.click();
		await expect(page).toHaveURL(/\/fr\/medecin-generaliste\/75-paris\/paris-15e-arrondissement$/);
	});

	test("an establishment is suggested by its name and opens its page", async ({ page }) => {
		await page.goto("/fr/recherche");
		await searchField(page, "quoi").pressSequentially("Hopital Fictif");
		const option = page
			.getByRole("group", { name: "Établissements" })
			.getByRole("option", { name: /Fictif de Test/ });
		await expect(option).toBeVisible();
		await expect(option).toContainText("Paris 13e Arrondissement");
		await option.click();
		await expect(page).toHaveURL(/\/fr\/etablissement\/hopital-fictif-de-test-759999001$/);
	});

	test("an empty “Qui ?” suggests the most common specialties", async ({ page }) => {
		await page.goto("/fr");
		await searchField(page, "quoi").focus();
		const common = page.getByRole("group", { name: "Spécialités courantes" });
		await expect(common.getByRole("option", { name: "Médecin généraliste" })).toBeVisible();
		expect(await common.getByRole("option").count()).toBeLessThanOrEqual(6);
		await page.keyboard.press("Escape");
		await expect(common).toHaveCount(0);
		expect(await axeViolations(page)).toEqual([]);
	});

	test("“kine” suggests the physiotherapists and goes to their hub, never look-alike names (#290)", async ({
		page,
	}) => {
		await page.goto("/fr");
		await searchField(page, "quoi").pressSequentially("kine");
		const specialties = page.getByRole("group", { name: "Spécialités" });
		await expect(
			specialties.getByRole("option", { name: "Masseur-kinésithérapeute" }),
		).toBeVisible();
		// The text names care, so no practitioner is suggested by a name that looks like it.
		await expect(page.getByRole("group", { name: "Professionnels" })).toHaveCount(0);
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/\/fr\/masseur-kinesitherapeute$/);
	});

	test("“opticien” in Lyon names care France does not list, never look-alike names", async ({
		page,
	}) => {
		await page.goto("/fr/recherche?quoi=opticien&ou=lyon");
		await expect(
			page.getByRole("heading", { name: "« opticien » n’est pas encore dans l’annuaire" }),
		).toBeVisible();
		await expect(page.getByRole("list", { name: "Résultats" })).toHaveCount(0);
		await expect(
			page.getByRole("main").getByRole("link", { name: "Parcourir l’annuaire" }),
		).toBeVisible();
		// Nor in the suggestions: the text names care, so no practitioner is suggested by name.
		await searchField(page, "quoi").fill("");
		await searchField(page, "quoi").pressSequentially("opticien");
		await expect(page.getByText("Aucune suggestion.", { exact: false })).toBeVisible();
		await expect(page.getByRole("group", { name: "Professionnels" })).toHaveCount(0);
	});
});

for (const [path, box, name, typed, suggested] of [
	["/fr/recherche", "Qui ?", "quoi", "Fict", /Jean-Pierre Fictif/],
	["/fr-en/search", "Where?", "ou", "Paris 15", /Paris 15e Arrondissement/],
] as const) {
	test(`“${box}” suggests what was typed before the page hydrated (#159)`, async ({ page }) => {
		// The page's JavaScript is held: the box stays the printed one until it is released.
		let release = () => {};
		const released = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route(/\/_next\/static\/chunks\/.+\.js$/, async (route) => {
			await released;
			await route.continue();
		});
		await page.goto(path, { waitUntil: "domcontentloaded" });
		// The printed form: the one with suggestions loads on first use (`DeferredSearchForm`).
		await searchField(page, name).pressSequentially(typed);
		const option = page.getByRole("option", { name: suggested });
		await expect(option).toHaveCount(0);
		release();
		// Without another keystroke.
		await expect(option).toBeVisible();
		const field = page.getByRole("combobox", { name: box });
		await expect(field).toHaveValue(typed);
		await expect(field).toBeFocused();
	});
}

test("the home search gets its suggestions on first use, keeping the text and the focus", async ({
	page,
}) => {
	await page.goto("/fr");
	// The plain GET form until the visitor reaches it: no combo box code at load (the country
	// is a native select, a combo box to assistive tech, in both forms).
	await expect(searchField(page, "quoi")).toHaveAttribute("type", "search");
	await expect(page.getByRole("combobox", { name: /^(Qui|Où) \?$/ })).toHaveCount(0);
	await searchField(page, "quoi").focus();
	await page.keyboard.type("Fic");
	const who = page.getByRole("combobox", { name: "Qui ?" });
	await expect(who).toBeFocused();
	await expect(who).toHaveValue("Fic");
	await page.keyboard.type("t");
	const option = page.getByRole("option", { name: /Jean-Pierre Fictif/ });
	await expect(option).toBeVisible();
	await option.click();
	await expect(page).toHaveURL(FICTIF_PAGE);
});

test.describe("a place of another market", () => {
	/*
	 * The synthetic places of the other markets: Glasgow (UK dental and GP practices), Salzburg
	 * (Austrian dentists), Brno and Praha (Czech dentists), Paris (French dentists), Roma and
	 * Milano (Italian pharmacies and hospitals), Genève, Zürich and Lugano (Swiss pharmacies,
	 * hospitals and nursing homes), Rīga, Sigulda, Valmiera and Daugavpils (Latvian GP practices,
	 * hospitals and pharmacies).
	 */
	for (const [from, to] of [
		["/fr/recherche?quoi=dentiste&ou=Glasgow", "/gb/dental-practices/glasgow-city/glasgow"],
		["/fr/recherche?quoi=dentiste&ou=Salzburg", "/at/zahnaerzte/salzburg/salzburg"],
		["/fr/recherche?quoi=dentiste&ou=Praha", "/cz/zubni-lekar/praha"],
		["/fr/recherche?quoi=zubar&ou=Brno", "/cz/zubni-lekar/brno-mesto/brno"],
		// Spain: "dentiste" on /fr, "zubař" on /cz, "GP" on /gb, for Madrid; France in Spanish too.
		["/fr/recherche?quoi=dentiste&ou=Madrid", "/es/dentistas/madrid/madrid"],
		[`/cz/hledat?quoi=${encodeURIComponent("zubař")}&ou=Madrid`, "/es/dentistas/madrid/madrid"],
		["/gb/search?quoi=GP&ou=Madrid", "/es/centros-de-salud/madrid/madrid"],
		["/fr-es/buscar?quoi=farmacia&ou=Madrid", "/es/farmacias/madrid/madrid"],
		["/fr/recherche?quoi=dentiste&ou=Barcelona", "/es/dentistas/barcelona/barcelona"],
		// Lithuania: "dentiste" on /fr and "hospital" on /gb for Vilnius, a city municipality's city
		// whose page is its municipality's; Lithuania by name, its home.
		[
			"/fr/recherche?quoi=dentiste&ou=Vilnius",
			"/lt/odontologijos-klinikos/vilniaus-miesto-savivaldybe",
		],
		["/gb/search?quoi=hospital&ou=Klaip%C4%97da", "/lt/ligonines/klaipedos-miesto-savivaldybe"],
		["/fr/recherche?ou=Lituanie", "/lt"],
		// Malta: "pharmacie" on /fr and "chemist" on /gb for Valletta; Malta by name, its home.
		[
			"/fr/recherche?quoi=pharmacie&ou=Valletta",
			"/mt/community-pharmacies/southern-harbour/valletta",
		],
		["/fr/recherche?ou=Malte", "/mt"],
		// Croatia: "dentiste" on /fr for Split; Croatia by name, its home.
		["/fr/recherche?quoi=dentiste&ou=Split", "/hr/dentalna-medicina/splitsko-dalmatinska/split"],
		["/fr/recherche?ou=Croatie", "/hr"],
		// Croatia's institutions: a French laboratory search for Split (#250), by France's
		// laboratories' listing since #323.
		["/fr/recherche?quoi=laboratoire&ou=Split", "/hr/laboratoriji/splitsko-dalmatinska/split"],
		// Its pharmacies, read from HZZO's .xls list (#251).
		["/fr/recherche?quoi=pharmacie&ou=Split", "/hr/ljekarne/splitsko-dalmatinska/split"],
		// Spain by name: its home, never "not covered yet".
		["/fr/recherche?ou=Espagne", "/es"],
		["/es/buscar?quoi=dentista&ou=Paris", "/fr-es/chirurgien-dentiste/75-paris"],
		// Germany: "hôpital" on /fr, "hospital" on /es, "Klinik" on /fr-de, for Berlin, a kreisfreie
		// Stadt whose page is its Kreis's; "pharmacie" for Erfurt.
		[`/fr/recherche?quoi=${encodeURIComponent("hôpital")}&ou=Berlin`, "/de/krankenhaeuser/berlin"],
		["/es/buscar?quoi=hospital&ou=Berlin", "/de/krankenhaeuser/berlin"],
		["/fr-de/suche?quoi=Klinik&ou=Berlin", "/de/krankenhaeuser/berlin"],
		["/fr/recherche?quoi=pharmacie&ou=Erfurt", "/de/apotheken/erfurt"],
		[
			"/de/suche?quoi=Krankenhaus&ou=Unterhaching",
			"/de/krankenhaeuser/landkreis-muenchen/unterhaching",
		],
		// France and Czechia list no hospitals: their words still reach Poland's and Spain's.
		[`/fr/recherche?quoi=${encodeURIComponent("hôpital")}&ou=Warszawa`, "/pl/szpitale/warszawa"],
		[
			`/fr/recherche?quoi=${encodeURIComponent("hôpital")}&ou=Madrid`,
			"/es/hospitales/madrid/madrid",
		],
		["/cz/hledat?quoi=nemocnice&ou=Warszawa", "/pl/szpitale/warszawa"],
		// Austria lists none: "hôpital" (France's hospitals since #323) is care it does not list.
		[`/fr/recherche?quoi=${encodeURIComponent("hôpital")}&ou=Wien`, "/at/suche?ou=Wien"],
		// Germany lists the dental practices OpenStreetMap maps (#376): its listing for Berlin; it
		// lists no midwives: its search, with the place set; Germany by name: its home.
		["/fr/recherche?quoi=dentiste&ou=Berlin", "/de/zahnarztpraxen/berlin"],
		["/fr/recherche?quoi=sage-femme&ou=Berlin", "/de/suche?ou=Berlin"],
		["/fr/recherche?ou=Allemagne", "/de"],
		["/de/suche?quoi=Zahnarzt&ou=Paris", "/fr-de/chirurgien-dentiste/75-paris"],
		["/fr-en/search?quoi=GP&ou=Glasgow", "/gb/gp-practices/glasgow-city/glasgow"],
		// Italy, the city typed in French or English: its Italian name.
		["/fr/recherche?quoi=pharmacie&ou=Rome", "/it/farmacie/roma/roma"],
		["/fr/recherche?quoi=h%C3%B4pital&ou=Rome", "/it/ospedali/roma/roma"],
		["/gb/search?quoi=pharmacy&ou=Milan", "/it/farmacie/milano/milano"],
		["/fr-it/cerca?quoi=farmacia&ou=Roma", "/it/farmacie/roma/roma"],
		["/fr/recherche?ou=Rome", "/it/cerca?ou=Roma"],
		// Switzerland by name: its home in the visitor's language (French, Italian, else German).
		["/fr/recherche?ou=Suisse", "/ch-fr"],
		["/gb/search?ou=Switzerland", "/ch"],
		["/it/cerca?ou=Svizzera", "/ch-it"],
		["/at/suche?ou=Schweiz", "/ch"],
		// A doctor is not listed in Switzerland: its search, without the care it does not list.
		["/fr/recherche?quoi=m%C3%A9decin&ou=Suisse", "/ch-fr"],
		// A Swiss city in any language: Switzerland's listing, in the visitor's language.
		["/fr/recherche?quoi=pharmacie&ou=Gen%C3%A8ve", "/ch-fr/pharmacies/canton-de-geneve/geneve"],
		["/fr/recherche?quoi=pharmacie&ou=Genf", "/ch-fr/pharmacies/canton-de-geneve/geneve"],
		["/gb/search?quoi=hospital&ou=Zurich", "/ch/spital/bezirk-zuerich/zuerich"],
		["/it/cerca?quoi=ospedale&ou=Lugano", "/ch-it/ospedali/distretto-di-lugano/lugano"],
		["/at/suche?quoi=Pflegeheim&ou=Z%C3%BCrich", "/ch/pflegeheim/bezirk-zuerich/zuerich"],
		// Estonia by name: its home, in Estonian.
		["/fr/recherche?ou=Estonie", "/ee"],
		["/gb/search?ou=Estonia", "/ee"],
		["/de/suche?ou=Estland", "/ee"],
		// Norway by name: its home, in Norwegian.
		["/fr/recherche?ou=Norv%C3%A8ge", "/no"],
		["/gb/search?ou=Norway", "/no"],
		["/de/suche?ou=Norwegen", "/no"],
		// Ireland by name, or a town of it: its pages, in English; "pharmacy" carried over from the
		// UK, "pharmacie" from France, "chemist" in Irish English.
		["/fr/recherche?ou=Irlande", "/ie"],
		["/gb/search?ou=Ireland", "/ie"],
		["/gb/search?quoi=pharmacy&ou=Cork", "/ie/pharmacy/cork/cork"],
		["/fr/recherche?quoi=pharmacie&ou=Cork", "/ie/pharmacy/cork/cork"],
		["/ie/search?quoi=chemist&ou=Cork", "/ie/pharmacy/cork/cork"],
		["/gb/search?ou=Dublin", "/ie/search?ou=Dublin"],
		// Cyprus by name: its home, in Greek.
		["/fr/recherche?ou=Chypre", "/cy"],
		["/gb/search?ou=Cyprus", "/cy"],
		["/de/suche?ou=Zypern", "/cy"],
		// Latvia by name: its home, in Latvian, never "not covered yet".
		["/fr/recherche?ou=Lettonie", "/lv"],
		["/gb/search?ou=Latvia", "/lv"],
		["/de/suche?ou=Lettland", "/lv"],
		// A Latvian place from any market, with or without its diacritics: Latvia's listing. Rīga
		// and Daugavpils are state cities, whose town page is their own.
		["/fr/recherche?quoi=pharmacie&ou=Riga", "/lv/aptiekas/riga"],
		["/gb/search?quoi=GP&ou=R%C4%ABga", "/lv/gimenes-arstu-prakses/riga"],
		["/gb/search?quoi=hospital&ou=Riga", "/lv/slimnicas/riga"],
		[
			"/fr/recherche?quoi=m%C3%A9decin%20g%C3%A9n%C3%A9raliste&ou=Sigulda",
			"/lv/gimenes-arstu-prakses/siguldas-novads/sigulda",
		],
		["/de/suche?quoi=Krankenhaus&ou=Valmiera", "/lv/slimnicas/valmieras-novads/valmiera"],
		["/it/cerca?quoi=farmacia&ou=Daugavpils", "/lv/aptiekas/daugavpils"],
		// Latvia lists no dentists: its search, with the place set.
		["/fr/recherche?quoi=dentiste&ou=Riga", "/lv/meklet?ou=Riga"],
		// Sweden by name, or a city of it: its pages, in Swedish; "pharmacie" carried over from France.
		["/fr/recherche?ou=Su%C3%A8de", "/se"],
		["/gb/search?ou=Sweden", "/se"],
		["/no/sok?ou=Sverige", "/se"],
		["/fr/recherche?quoi=pharmacie&ou=Stockholm", "/se/apoteken/stockholms-lan/stockholm"],
		["/gb/search?ou=Stockholm", "/se/sok?ou=Stockholm"],
		// The Netherlands by name, or a city of it: its pages, in Dutch; "pharmacie" and "hospital"
		// carried over from France and the UK.
		["/fr/recherche?ou=Pays-Bas", "/nl"],
		["/gb/search?ou=Netherlands", "/nl"],
		["/fr/recherche?quoi=pharmacie&ou=Amsterdam", "/nl/apotheek/noord-holland/amsterdam"],
		["/gb/search?quoi=hospital&ou=Utrecht", "/nl/ziekenhuis/utrecht/utrecht"],
		// Belgium by name, or a city of it: its pages, in French for a French reader, else in Dutch.
		["/fr/recherche?ou=Belgique", "/be-fr"],
		["/gb/search?ou=Belgium", "/be"],
		["/fr/recherche?quoi=maison%20de%20repos&ou=Li%C3%A8ge", "/be-fr/maisons-de-repos/liege/liege"],
		["/gb/search?quoi=hospital&ou=Gent", "/be/ziekenhuizen/oost-vlaanderen/gent"],
		// Denmark by name, or a city of it: its pages, in Danish; "pharmacie" carried over from France.
		["/fr/recherche?ou=Danemark", "/dk"],
		["/gb/search?ou=Denmark", "/dk"],
		["/fr/recherche?quoi=pharmacie&ou=Aarhus", "/dk/apoteker/midtjylland/aarhus"],

		// Slovakia by name, or a town of its two covered regions: its pages, in Slovak;
		// "pharmacie" carried over from France.
		["/fr/recherche?ou=Slovaquie", "/sk"],
		["/gb/search?ou=Slovakia", "/sk"],
		["/fr/recherche?quoi=pharmacie&ou=Zvolen", "/sk/lekarne/zvolen/zvolen"],
		// Iceland by name, or a town of it: its pages, in Icelandic.
		["/fr/recherche?ou=Islande", "/is"],
		["/gb/search?ou=Iceland", "/is"],
		["/fr/recherche?quoi=pharmacie&ou=Akureyri", "/is/lyfjabudir/nordurland-eystra/akureyri"],
		// In the visitor's language when that market offers it: France in English.
		["/gb/search?quoi=dentist&ou=Paris", "/fr-en/chirurgien-dentiste/75-paris"],
		// The UK lists no cardiologists: its search, with the place set.
		["/fr/recherche?quoi=cardiologue&ou=Glasgow", "/gb/search?ou=Glasgow"],
	] as const) {
		test(`${from} redirects (307) to ${to}`, async ({ request }) => {
			const response = await request.get(from, { maxRedirects: 0 });
			expect(response.status()).toBe(307);
			const location = new URL(response.headers().location ?? "", "http://localhost");
			expect(location.pathname + location.search).toBe(to);
		});
	}

	test("a search of the page's own market stays there", async ({ request }) => {
		const response = await request.get("/fr/recherche?quoi=dentiste&ou=Paris", {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(307);
		expect(response.headers().location).toMatch(/\/fr\/chirurgien-dentiste\/75-paris$/);
	});
});

test.describe("the country searched", () => {
	test("is the page's market, and another one moves the search there", async ({ page }) => {
		await page.goto("/fr/recherche");
		const country = page.getByRole("combobox", { name: "Pays" });
		await expect(country).toHaveValue("fr");
		await expect(country.getByRole("option")).toHaveText([
			"France",
			"Autriche",
			"Royaume-Uni",
			"Tchéquie",
			"Espagne",
			"Italie",
			"Allemagne",
			"Suisse",
			"Estonie",
			"Pologne",
			"Norvège",
			"Irlande",
			"Finlande",
			"Lituanie",
			"Slovénie",
			"Chypre",
			"Lettonie",
			"Suède",
			"Malte",
			"Croatie",
			"Pays-Bas",
			"Belgique",
			"Danemark",
			"Slovaquie",
			"Islande",
		]);
		await country.selectOption({ label: "Royaume-Uni" });
		// The places suggested are the UK's.
		await searchField(page, "ou").pressSequentially("Glasg");
		await expect(page.getByRole("option", { name: /Glasgow/ }).first()).toBeVisible();
		await page.getByRole("combobox", { name: "Où ?" }).fill("");
		await page.getByRole("combobox", { name: "Qui ?" }).fill("dentiste");
		await page.getByRole("button", { name: "Chercher", includeHidden: true }).click();
		await expect(page).toHaveURL(/\/gb\/dental-practices$/);
	});

	test("is printed in the market's language on its pages", async ({ page }) => {
		await page.goto("/cz/hledat");
		await expect(page.getByRole("combobox", { name: "Země" })).toHaveValue("cz");
		await page.goto("/at/suche");
		await expect(page.getByRole("combobox", { name: "Land" })).toHaveValue("at");
		await page.goto("/es/buscar");
		await expect(page.getByRole("combobox", { name: "País" })).toHaveValue("es");
		await page.goto("/fr-es/buscar");
		await expect(page.getByRole("combobox", { name: "País" })).toHaveValue("fr");
		await page.goto("/de/suche");
		await expect(page.getByRole("combobox", { name: "Land" })).toHaveValue("de");
		await page.goto("/fr-de/suche");
		await expect(page.getByRole("combobox", { name: "Land" })).toHaveValue("fr");
		await page.goto("/si/iskanje");
		await expect(page.getByRole("combobox", { name: "Država" })).toHaveValue("si");
		await page.goto("/hr/trazilica");
		await expect(page.getByRole("combobox", { name: "Država" })).toHaveValue("hr");
		// Switzerland, in each of its languages: one market, `ch`.
		await page.goto("/ch/suche");
		await expect(page.getByRole("combobox", { name: "Land" })).toHaveValue("ch");
		await page.goto("/ch-fr/recherche");
		await expect(page.getByRole("combobox", { name: "Pays" })).toHaveValue("ch");
		await page.goto("/ch-it/cerca");
		await expect(page.getByRole("combobox", { name: "Paese" })).toHaveValue("ch");
		// Ireland: `ie`.
		await page.goto("/ie/search");
		await expect(page.getByRole("combobox", { name: "Country" })).toHaveValue("ie");
		await page.goto("/lv/meklet");
		await expect(page.getByRole("combobox", { name: "Valsts" })).toHaveValue("lv");
		// Sweden: `se`.
		await page.goto("/se/sok");
		await expect(page.getByRole("combobox", { name: "Land" })).toHaveValue("se");
	});

	test.describe("without JavaScript", () => {
		test.use({ javaScriptEnabled: false });

		test("the home form submits the country chosen", async ({ page }) => {
			await page.goto("/fr");
			await searchField(page, "quoi").fill("dentiste");
			await page.getByRole("combobox", { name: "Pays" }).selectOption("cz");
			await page.getByRole("button", { name: "Chercher" }).click();
			await expect(page).toHaveURL(/\/cz\/zubni-lekar$/);
		});
	});
});

test.describe("a place in a country Apercura does not cover yet", () => {
	const OPEN_COUNTRIES = [
		["France", "/fr"],
		["Autriche", "/at"],
		["Royaume-Uni", "/gb"],
		["Tchéquie", "/cz"],
		["Espagne", "/es"],
		["Italie", "/it"],
		["Allemagne", "/de"],
		["Suisse", "/ch-fr"],
		["Estonie", "/ee"],
		["Pologne", "/pl"],
		["Norvège", "/no"],
		["Irlande", "/ie"],
		["Finlande", "/fi"],
		["Lituanie", "/lt"],
		["Chypre", "/cy"],
		["Lettonie", "/lv"],
		["Suède", "/se"],
		["Malte", "/mt"],
		["Pays-Bas", "/nl"],
		["Belgique", "/be-fr"],
		["Danemark", "/dk"],
		["Slovaquie", "/sk"],
		["Islande", "/is"],
	] as const;

	test("“dentiste” in Budapest says so, lists the open countries, and passes axe", async ({
		page,
	}) => {
		const response = await page.goto("/fr/recherche?quoi=dentiste&ou=Budapest");
		// Rendered on the search page itself, not sent to another market.
		expect(response?.status()).toBe(200);
		await expect(page).toHaveURL(/\/fr\/recherche\?quoi=dentiste&ou=Budapest$/);
		await expect(
			page.getByRole("heading", { name: "Apercura ne couvre pas encore la Hongrie" }),
		).toBeVisible();
		const main = page.getByRole("main");
		for (const [name, href] of OPEN_COUNTRIES) {
			await expect(main.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
		}
		// Not the generic answer for a place nobody knows.
		await expect(page.getByText("Nous ne connaissons pas le lieu")).toHaveCount(0);
		expect(await axeViolations(page)).toEqual([]);
	});

	test("a country typed in “Où ?” is named, in the visitor's language", async ({ page }) => {
		await page.goto("/fr-en/search?quoi=dentist&ou=Hongrie");
		await expect(
			page.getByRole("heading", { name: "Apercura does not cover Hungary yet" }),
		).toBeVisible();
		await expect(page.getByRole("main").getByRole("link", { name: "France" })).toHaveAttribute(
			"href",
			"/fr-en",
		);
		await expect(
			page.getByRole("main").getByRole("link", { name: "United Kingdom" }),
		).toHaveAttribute("href", "/gb");
	});

	test("an open country typed in “Où ?” moves the search to that market (307)", async ({
		request,
	}) => {
		const response = await request.get("/fr/recherche?ou=Autriche", { maxRedirects: 0 });
		expect(response.status()).toBe(307);
		expect(new URL(response.headers().location ?? "", "http://localhost").pathname).toBe("/at");
	});
});

test.describe("a capital or main city beside smaller places of the same name (#195)", () => {
	/*
	 * The synthetic places of each open market's main cities. Vilnius has a village of its name in
	 * Kauno rajono beside it, as the real one in Kupiškis: the capital is still the one meant.
	 */
	const CITIES = {
		LT: ["Vilnius", "Kaunas"],
		EE: ["Tallinn", "Tartu"],
		SI: ["Ljubljana", "Maribor"],
		PL: ["Warszawa", "Kraków"],
		FI: ["Helsinki"],
		NO: ["Oslo", "Bergen"],
		IE: ["Dublin", "Cork"],
		CZ: ["Praha"],
		AT: ["Wien"],
		CH: ["Bern", "Zürich"],
		ES: ["Madrid"],
		IT: ["Roma"],
		DE: ["Berlin"],
		FR: ["Paris"],
	} as const;
	const CHOICE = 'aria-labelledby="places-heading"';

	for (const locale of LOCALES) {
		test(`from ${LOCALE_PREFIXES[locale]}, each one is searched without asking which`, async ({
			request,
		}) => {
			for (const [country, cities] of Object.entries(CITIES)) {
				for (const city of cities) {
					const response = await request.get(
						`${LOCALE_PREFIXES[locale]}/recherche?ou=${encodeURIComponent(city)}`,
					);
					expect(response.status(), city).toBe(200);
					const path = new URL(response.url()).pathname;
					const landed = LOCALES.filter(
						(other) =>
							path === LOCALE_PREFIXES[other] || path.startsWith(`${LOCALE_PREFIXES[other]}/`),
					).sort((a, b) => LOCALE_PREFIXES[b].length - LOCALE_PREFIXES[a].length)[0];
					expect(landed && marketOf(landed), `${city} from ${locale}`).toBe(country);
					expect(await response.text(), `${city} from ${locale}`).not.toContain(CHOICE);
				}
			}
		});
	}

	test("Vilnius and its care go to the capital's pages directly", async ({ request }) => {
		const response = await request.get("/lt/paieska?quoi=odontologas&ou=Vilnius", {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(307);
		expect(new URL(response.headers().location ?? "", "http://localhost").pathname).toBe(
			"/lt/odontologijos-klinikos/vilniaus-miesto-savivaldybe",
		);
	});

	test("the village is still found by its municipality", async ({ page }) => {
		await page.goto(`/lt/paieska?ou=${encodeURIComponent("Vilnius (52)")}`);
		await expect(page.locator(`[${CHOICE}]`)).toHaveCount(0);
	});

	test("two places nothing tells apart still ask which", async ({ page }) => {
		// Ballina: two Irish towns of about 10,000 people; Birštonas: a town and a village.
		await page.goto("/ie/search?ou=Ballina");
		await expect(
			page.getByRole("heading", { name: "Several places are called “Ballina”" }),
		).toBeVisible();
		await expect(page.locator(`[${CHOICE}] li`)).toHaveCount(2);
		await page.goto(`/lt/paieska?ou=${encodeURIComponent("Birštonas")}`);
		await expect(
			page.getByRole("heading", { name: "Pavadinimą „Birštonas“ turi kelios vietovės" }),
		).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
});

/*
 * The place chosen among the places of one name leads to that place (#288), in every market with
 * homonyms in the SYNTHETIC fixtures: two Newtons in two English authorities, two Ballinas in two
 * Irish counties, two Αγία Μαρίνα in two Cypriot districts, two Birštonas in one Lithuanian
 * municipality, Malta's two Rabats. The choice names the place itself (`lieu`), whatever the
 * format of the market's codes: it once wrote the UK's, Ireland's and Cyprus's in brackets, which
 * the search did not read ("We do not know the place 'Keswick (E06000063)'").
 */
test.describe("names a search reads as the patient means them (#288)", () => {
	test("a Slovenian health centre lists its doctors, by its name or its abbreviation", async ({
		page,
	}) => {
		for (const quoi of ["Zdravstveni dom Primer Ljubljana", "ZD Ljubljana"]) {
			await page.goto(`/si/iskanje?quoi=${encodeURIComponent(quoi)}`);
			const results = page.getByRole("list", { name: /rezultat/i });
			await expect(results.getByRole("link", { name: "Ana Primer" }).first()).toBeVisible();
			await expect(results).toContainText("Zdravstveni dom Primer Ljubljana");
		}
	});

	test("a Swiss town typed in “Wer?” alone lists its places of care", async ({ page }) => {
		await page.goto("/ch/suche?quoi=Binningen");
		await expect(page.locator("#results-heading")).toContainText("Binningen");
	});

	test("a Swiss commune is found by its name without the canton's qualifier", async ({ page }) => {
		await page.goto("/ch/suche?ou=Carouge");
		await expect(page.locator("#results-heading")).toContainText("Carouge (GE)");
	});
});

test.describe("a place chosen among the places of its name (#288)", () => {
	const CHOICE = 'aria-labelledby="places-heading"';
	/** The search of the place chosen, which lists none of the kind (#347). */
	const SEARCH_OF_PLACE = /\/(?:gb\/search|cy\/anazitisi)\?quoi=[^&]+&ou=[^&]+&lieu=\d+$/;
	const cases: {
		search: string;
		/**
		 * The choice's link, by its name and hint, where it leads, and, when the place lists none of
		 * the kind, its department's listing the search offers instead (#347).
		 */
		choices: [RegExp, RegExp, string?][];
	}[] = [
		{
			search: "/gb/search?quoi=GP&ou=Newton",
			choices: [
				[/Newton\s*Stockton-on-Tees/, SEARCH_OF_PLACE, "/gb/gp-practices/stockton-on-tees"],
				[/Newton\s*Birmingham/, SEARCH_OF_PLACE, "/gb/gp-practices/birmingham"],
			],
		},
		{
			search: "/ie/search?quoi=pharmacy&ou=Ballina",
			choices: [
				[/Ballina\s*County Mayo/, /\/ie\/pharmacy\/mayo\/ballina$/],
				[/Ballina\s*County Tipperary/, /\/ie\/search\?quoi=pharmacy&ou=Ballina&lieu=\d+$/],
			],
		},
		{
			search: `/cy/anazitisi?quoi=${encodeURIComponent("φαρμακείο")}&ou=${encodeURIComponent("Αγία Μαρίνα")}`,
			choices: [
				[/Αγία Μαρίνα\s*Επαρχία Λευκωσίας/, SEARCH_OF_PLACE, "/cy/farmakeia/eparchia-lefkosias"],
				[/Αγία Μαρίνα\s*Επαρχία Πάφου/, SEARCH_OF_PLACE, "/cy/farmakeia/eparchia-pafou"],
			],
		},
		{
			search: "/mt/search?quoi=pharmacy&ou=Rabat",
			choices: [[/Rabat \(Gozo\)/, /\/mt\/community-pharmacies\/gozo-and-comino\/rabat-gozo$/]],
		},
	];

	for (const { search, choices } of cases) {
		for (const [choice, landing, around] of choices) {
			test(`${decodeURIComponent(search)}: ${choice.source}`, async ({ page }) => {
				await page.goto(search);
				const places = page.locator(`[${CHOICE}]`);
				await expect(places.locator("li")).toHaveCount(2);
				await places.getByRole("link", { name: choice }).click();
				await expect(page).toHaveURL(landing);
				if (around) {
					await expect(page.getByRole("main").locator(`a[href="${around}"]`)).toBeVisible();
				}
				// Never the place unknown, never the same question again (the page left stays in the
				// document, hidden, for a return: only the page shown counts).
				await expect(page.getByRole("main").locator(`[${CHOICE}]`)).toHaveCount(0);
				await expect(page.getByRole("main")).not.toContainText(
					/do not know the place|Δεν γνωρίζουμε/,
				);
			});
		}
	}

	test("two villages of one name in one municipality: each is its own", async ({ page }) => {
		await page.goto(`/lt/paieska?ou=${encodeURIComponent("Birštonas")}`);
		const links = page.locator(`[${CHOICE}] li a`);
		await expect(links).toHaveCount(2);
		const hrefs = await links.evaluateAll((anchors) =>
			anchors.map((anchor) => anchor.getAttribute("href") ?? ""),
		);
		expect(
			new Set(hrefs.map((href) => new URL(href, "http://x").searchParams.get("lieu"))).size,
		).toBe(2);
		// The town lists its place of care; the village has none.
		const counts: number[] = [];
		for (const href of hrefs) {
			await page.goto(href);
			await expect(page.getByRole("main").locator(`[${CHOICE}]`)).toHaveCount(0);
			await expect(page.getByRole("main")).not.toContainText("nežinome");
			counts.push(await page.locator("#results-heading").count());
		}
		expect(counts.sort()).toEqual([0, 1]);
	});

	test("an old link with a department code in brackets still names its place", async ({ page }) => {
		// Paphos's Αγία Μαρίνα lists no pharmacy: the search says so and offers its district's.
		await page.goto(
			`/cy/anazitisi?quoi=${encodeURIComponent("φαρμακείο")}&ou=${encodeURIComponent("Αγία Μαρίνα (6)")}`,
		);
		const main = page.getByRole("main");
		await expect(main.locator(`[${CHOICE}]`)).toHaveCount(0);
		await expect(main.locator('a[href="/cy/farmakeia/eparchia-pafou"]')).toBeVisible();
	});
});

for (const path of [
	"/fr/recherche?quoi=Essai&ou=75015",
	"/fr/recherche?quoi=H%C3%B4pital+Fictif",
	"/fr/recherche",
	"/fr/recherche?quoi=Zzzzzz",
	"/fr/recherche?ou=Nullepart",
	"/fr-en/search?quoi=Essai",
]) {
	test(`${path} has no axe violations`, async ({ page }) => {
		await page.goto(path);
		await expect(page.locator("main h1")).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});
}

/*
 * The places' other names (#221), over the SYNTHETIC fixtures: Ireland's gazetteer localities
 * (packages/etl/fixtures/ie), Statistics Finland's Swedish names (fixtures/fi) and GeoNames'
 * localities, exonyms and Cyrillic names (fixtures/geonames, `etl:place-names`).
 */
test.describe("a place found by another of its names (#221)", () => {
	for (const [path, place] of [
		["/ie/search?ou=Tallaght", "Dublin"],
		["/ie/search?ou=Ballincollig", "Cork"],
		["/se/sok?ou=Visby", "Gotland"],
		["/se/sok?ou=S%C3%B6dermalm", "Stockholm"],
		["/fi/haku?ou=Ivalo", "Inari"],
		["/fi/haku?ou=Helsingfors", "Helsinki"],
		[`/ee/otsing?ou=${encodeURIComponent("Нарва")}`, "Narva"],
		[`/lv/meklet?ou=${encodeURIComponent("Рига")}`, "Rīga"],
		[`/lt/paieska?ou=${encodeURIComponent("Вильнюс")}`, "Vilnius"],
		["/cy/anazitisi?ou=Limassol", "Λεμεσός"],
		["/nl/zoeken?ou=Scheveningen", "s-Gravenhage"],
		["/nl/zoeken?ou=Snits", "Súdwest-Fryslân"],
		// #347: an Austrian Gemeinde's locality, an Italian comune's frazione and German name, a
		// Maltese locality's English name, a French commune's former commune.
		[`/at/suche?ou=${encodeURIComponent("Göss")}`, "Leoben"],
		["/it/cerca?ou=Fregene", "Fiumicino"],
		["/it/cerca?ou=Bozen", "Bolzano"],
		[`/mt/search?ou=${encodeURIComponent("St Julian's")}`, "San Ġiljan"],
	] as const) {
		test(`${decodeURIComponent(path)} lists the places of care of ${place}`, async ({ page }) => {
			await page.goto(path);
			await expect(page.locator("#results-heading")).toContainText(place);
		});
	}

	// A French commune's former commune (#347), found as the place it is in. Bron's one fixture
	// practitioner, Julie Modele, is the page `claims.spec.ts` objects to and purges: when that test
	// runs first in the same shard, Bron has no places of care, and no results page names it (#350's
	// CI). The place's suggestion reads the places and their other names only, whichever ran first.
	test("Ancienne-Commune-Fictive is offered as Bron's former commune", async ({ page }) => {
		await page.goto("/fr/recherche");
		const where = searchField(page, "ou");
		await where.click();
		await where.pressSequentially("Ancienne-Comm");
		const option = page.getByRole("option", { name: /Ancienne-Commune-Fictive/ });
		await expect(option).toBeVisible();
		await expect(option).toContainText("Bron");
		await option.click();
		await expect(where).toHaveValue("Ancienne-Commune-Fictive");
	});

	test("a listing in a locality goes to its town's listing page", async ({ page }) => {
		await page.goto("/ie/search?quoi=pharmacy&ou=Tallaght");
		await expect(page).toHaveURL(/\/ie\/pharmacy\/dublin\/dublin$/);
		// From the French pages: Finland's Helsinki, found by its Swedish name.
		await page.goto("/fr/recherche?ou=Helsingfors");
		await expect(page).toHaveURL(/\/fi\//);
	});

	test("the suggestions offer the other name, with the place it is in", async ({ page }) => {
		await page.goto("/ie/search");
		const where = searchField(page, "ou");
		await where.click();
		await where.pressSequentially("Tallag");
		const option = page.getByRole("option", { name: /Tallaght/ });
		await expect(option).toBeVisible();
		await expect(option).toContainText("Dublin");
		await option.click();
		await expect(where).toHaveValue("Tallaght");
	});

	test("Marsalforn is Żebbuġ (Gozo)'s, in the suggestions and the search (#347)", async ({
		page,
	}) => {
		await page.goto("/mt/search");
		const where = searchField(page, "ou");
		await where.click();
		await where.pressSequentially("Marsalf");
		const option = page.getByRole("option", { name: /Marsalforn/ });
		await expect(option).toBeVisible();
		await expect(option).toContainText("Żebbuġ (Gozo)");
		// Żebbuġ lists no pharmacy of its own: whatever the search offers instead, never an
		// unknown place.
		await page.goto("/mt/search?quoi=pharmacy&ou=Marsalforn");
		await expect(page.getByRole("main")).not.toContainText("do not know the place");
		await expect(page.getByRole("main")).toContainText("Gozo");
	});
});

/*
 * A search that finds nothing in a place says why (#347), over the SYNTHETIC fixtures: a town
 * whose county lists the kind but not the town itself (Killarney's pharmacies, Kerry's
 * elsewhere), a town of an area its market's sources leave out (Åland's Mariehamn, Brussels, the
 * German-speaking Community's Eupen), never a silent widening to the department's page.
 */
test.describe("a search with nothing in its place says why (#347)", () => {
	test("a town with none of the kind offers the nearest places and its county's list", async ({
		page,
		request,
	}) => {
		const path = "/ie/search?quoi=pharmacy&ou=Killarney";
		expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(200);
		await page.goto(path);
		const main = page.getByRole("main");
		await expect(main.getByRole("heading", { level: 2 }).first()).toContainText(
			"none listed in Killarney",
		);
		await expect(main.locator('a[href="/ie/pharmacy/kerry"]')).toBeVisible();
		await expect(main.locator('a[href^="/ie/pharmacy/kerry/"]').first()).toBeVisible();
		expect(await axeViolations(page)).toEqual([]);
	});

	test("Åland, which the Service Catalogue does not cover, is said not to be covered", async ({
		page,
	}) => {
		await page.goto("/fi/haku?quoi=centralsjukhus&ou=Mariehamn");
		const main = page.getByRole("main");
		await expect(main.getByRole("heading", { name: /ei vielä mukana/ })).toBeVisible();
		await expect(main).toContainText("Ahvenanmaa, joka järjestää itse terveydenhuoltonsa");
		// The home no longer names Åland among the organisers whose locations it lists.
		await page.goto("/fi");
		await expect(page.getByRole("main")).not.toContainText("Helsingin kaupunki, Ahvenanmaa");
	});

	test("a name searched in Brussels says which of its places of care are not listed", async ({
		page,
	}) => {
		await page.goto("/be/zoeken?quoi=Saint-Pierre&ou=Bruxelles");
		await expect(page.getByRole("main")).toContainText(
			"Gemeenschappelijke Gemeenschapscommissie (Iriscare)",
		);
		await page.goto("/be-fr/recherche?quoi=Saint-Pierre&ou=Bruxelles");
		await expect(page.getByRole("main")).toContainText(
			"Commission communautaire commune (Iriscare)",
		);
	});

	test("Eupen's care homes: the German-speaking Community's are not listed, Liège's are", async ({
		page,
		request,
	}) => {
		const path = "/be/zoeken?quoi=woonzorgcentrum&ou=Eupen";
		expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(200);
		await page.goto(path);
		const main = page.getByRole("main");
		await expect(main).toContainText("Duitstalige Gemeenschap");
		await expect(main.locator('a[href="/be/woonzorgcentra/luik"]')).toBeVisible();
		// The province's listing says it too.
		await page.goto("/be/woonzorgcentra/luik");
		await expect(page.getByRole("main")).toContainText("Duitstalige Gemeenschap");
	});
});

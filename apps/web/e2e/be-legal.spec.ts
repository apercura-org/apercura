import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/**
 * The institutional pages of the Belgian market, in Dutch (`/be`) and in French (`/be-fr`),
 * written for Belgian law, and its objection form. The e2e server sets no LEGAL_* variable: every
 * fact is a placeholder.
 */
const PAGES: readonly [string, "nl-BE" | "fr-BE"][] = [
	["/be/juridische-informatie", "nl-BE"],
	["/be/privacy", "nl-BE"],
	["/be/voorwaarden", "nl-BE"],
	["/be/toegankelijkheid", "nl-BE"],
	["/be/gegevens", "nl-BE"],
	["/be-fr/mentions-legales", "fr-BE"],
	["/be-fr/confidentialite", "fr-BE"],
	["/be-fr/conditions", "fr-BE"],
	["/be-fr/accessibilite", "fr-BE"],
	["/be-fr/donnees", "fr-BE"],
];

/** Each source's credit, word for word (adapter `belgium.registries`). */
const FLANDERS = "Bron: VAZG";
const PLACES = "GeoNames, geonames.org (CC BY 4.0)";
const INAMI = {
	nl: "Bron: RIZIV, lijst van de medische huizen (forfaitaire betaling)",
	fr: "Source : INAMI, liste des maisons médicales (paiement forfaitaire)",
} as const;

for (const [path, lang] of PAGES) {
	test(`${path} answers 200 in ${lang} with no axe violations, without another market's law`, async ({
		page,
	}) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", lang);
		const text = ((await page.locator("main").textContent()) ?? "").replace(/\s+/g, " ");
		for (const foreign of [
			"LCEN",
			"CNIL",
			"RGAA",
			"Pro Santé Connect",
			"RPPS",
			"DSGVO",
			"BDSG",
			"HDS",
			"UAVG",
			"Autoriteit Persoonsgegevens",
			"Burgerlijk Wetboek",
			"Open Government Licence",
		]) {
			expect(text, `${path} mentions ${foreign}`).not.toContain(foreign);
		}
		expect(await axeViolations(page)).toEqual([]);
		await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /^index/);
		// The same page in the market's other language, and no other market's.
		await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(2);
	});
}

test("the legal notice cites article XII.6 of the Code of Economic Law, its facts as placeholders", async ({
	page,
}) => {
	await page.goto("/be/juridische-informatie");
	await expect(page.getByText(/XII\.6/).first()).toBeVisible();
	await expect(page.getByText("{{PUBLISHER_NAME}}", { exact: true }).first()).toBeVisible();
	await page.goto("/be-fr/mentions-legales");
	await expect(page.getByText(/XII\.6/).first()).toBeVisible();
	await expect(page.getByText(/Code de droit économique/).first()).toBeVisible();
});

test("the privacy notice names the Data Protection Authority and its ruling on practitioners", async ({
	page,
}) => {
	await page.goto("/be/privacy");
	await expect(
		page.getByRole("link", { name: /Gegevensbeschermingsautoriteit/ }).first(),
	).toHaveAttribute("href", /gegevensbeschermingsautoriteit\.be/);
	await expect(page.getByText(/Drukpersstraat 35, 1000 Brussel/).first()).toBeVisible();
	await expect(page.getByText(/149\/2023/).first()).toBeVisible();
	await expect(page.getByText(/Europese Economische Ruimte/).first()).toBeVisible();
	await page.goto("/be-fr/confidentialite");
	await expect(
		page.getByRole("link", { name: /Autorité de protection des données/ }).first(),
	).toHaveAttribute("href", /autoriteprotectiondonnees\.be/);
	await expect(page.getByText(/rue de la Presse 35, 1000 Bruxelles/).first()).toBeVisible();
	await expect(page.getByText(/149\/2023/).first()).toBeVisible();
});

test("the privacy notice and the data page credit every source word for word", async ({ page }) => {
	for (const path of ["/be/privacy", "/be/gegevens", "/be-fr/confidentialite", "/be-fr/donnees"]) {
		await page.goto(path);
		await expect(page.getByText(FLANDERS, { exact: true }).first()).toBeVisible();
		await expect(page.getByText(PLACES, { exact: true }).first()).toBeVisible();
		await expect(page.getByText(/Agence pour une Vie de Qualité \(AViQ\)/).first()).toBeVisible();
		const language = path.startsWith("/be-fr") ? "fr" : "nl";
		await expect(page.getByText(INAMI[language], { exact: true }).first()).toBeVisible();
	}
});

test("the data page quotes INAMI's terms and links its disclaimer in the page's language (#333)", async ({
	page,
}) => {
	await page.goto("/be-fr/donnees");
	await expect(
		page
			.getByText(
				/libres de droit\. Les informations peuvent être utilisées gratuitement mais moyennant mention de la source/,
			)
			.first(),
	).toBeVisible();
	await expect(page.getByRole("link", { name: /inami\.fgov\.be/ }).first()).toHaveAttribute(
		"href",
		"https://www.inami.fgov.be/fr/disclaimer",
	);
	await expect(page.getByText(/Maisons médicales au forfait/).first()).toBeVisible();
	await page.goto("/be/gegevens");
	await expect(
		page
			.getByText(/vrij van rechten\. De informatie mag kosteloos maar mits bronvermelding/)
			.first(),
	).toBeVisible();
	await expect(page.getByRole("link", { name: /riziv\.fgov\.be/ }).first()).toHaveAttribute(
		"href",
		"https://www.riziv.fgov.be/nl/disclaimer",
	);
});

test("the data page links the licences and the lists, and says plainly what is not covered", async ({
	page,
}) => {
	await page.goto("/be/gegevens");
	await expect(
		page.getByRole("link", { name: /Modellicentie voor gratis hergebruik/ }).first(),
	).toHaveAttribute("href", /modellicentie-gratis-hergebruik/);
	await expect(
		page.getByRole("link", { name: /metadata\.vlaanderen\.be/ }).first(),
	).toHaveAttribute("href", /metadata\.vlaanderen\.be/);
	// The Public Service of Wallonia's own record of the list, not ODWB's copy of it (#280).
	await expect(
		page.getByRole("link", { name: /geoportail\.wallonie\.be/ }).first(),
	).toHaveAttribute("href", /geoportail\.wallonie\.be/);
	await expect(page.getByRole("link", { name: /odwb\.be/ })).toHaveCount(0);
	const notCovered = page.locator("#not-covered");
	await expect(notCovered).toContainText(/Brussel/);
	await expect(notCovered).toContainText(/Wallonië/);
	await expect(notCovered).toContainText(/FAGG/);
	await expect(page.locator("#remove form")).toBeVisible();
	await page.goto("/be-fr/donnees");
	await expect(page.locator("#not-covered")).toContainText(/hôpitaux de Bruxelles et de Wallonie/);
});

test("the data page dates the Walloon list as the list does, and claims no monthly update (#280)", async ({
	page,
}) => {
	// The fixture's records are of 30 November 2026 (`DATE_TRANS`).
	await page.goto("/be-fr/donnees");
	const updates = page.locator("#updates");
	await expect(updates).toContainText("Date de la liste wallonne (AViQ)");
	await expect(updates.locator('time[datetime="2026-11-30"]')).toBeVisible();
	await expect(updates).toContainText(/sans calendrier annoncé/);
	await expect(page.getByText(/Chaque mois, par l’AViQ/)).toHaveCount(0);
	await page.goto("/be/gegevens");
	await expect(page.locator("#updates")).toContainText("Datum van de Waalse lijst (AViQ)");
	await expect(page.locator('#updates time[datetime="2026-11-30"]')).toBeVisible();
	await expect(page.getByText(/Elke maand, door het AViQ/)).toHaveCount(0);
});

test("the accessibility statement is voluntary and links Unia", async ({ page }) => {
	await page.goto("/be/toegankelijkheid");
	await expect(page.getByText(/vrijwillig/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Unia/ })).toHaveAttribute("href", /unia\.be\/nl/);
	await page.goto("/be-fr/accessibilite");
	await expect(page.getByRole("link", { name: /Unia/ })).toHaveAttribute("href", /unia\.be\/fr/);
});

test.describe("the Belgian objection form", () => {
	const nationalId = `9${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
	const slug = `opposition-exemple-w${nationalId}`;
	let practitionerId = 0;

	test.beforeAll(async () => {
		const sql = testDb();
		try {
			const [row] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, slug, indexable)
				VALUES ('BE', 'BE-AVIQ', ${nationalId}, '', 'Opposition Exemple', '', 'Opposition Exemple',
					'BE_CARE_HOME', ${slug}, false)
				RETURNING id
			`;
			practitionerId = row?.id ?? 0;
		} finally {
			await sql.end();
		}
	});

	test.afterAll(async () => {
		const sql = testDb();
		try {
			await sql`DELETE FROM directory.practitioners WHERE id = ${practitionerId}`;
		} finally {
			await sql.end();
		}
	});

	test("withholds a page found by its address, answering in French", async ({ page }) => {
		// A client of its own: the public forms' rate limit is per client (5 an hour), and the other
		// markets' objection specs use 10.77, 10.92 to 10.97, 10.166 to 10.176 or the default client.
		await page.setExtraHTTPHeaders({
			"x-forwarded-for": `10.177.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
		});
		await page.goto("/be-fr/donnees#remove");
		const form = page.locator("#remove form");
		await form
			.getByRole("textbox")
			.first()
			.fill(`https://apercura.org/be-fr/etablissement/${slug}`);
		await form.getByLabel(/e-mail|courriel/i).fill("opposition@example.test");
		// React Aria draws the box over the native input.
		await form.getByRole("checkbox").check({ force: true });
		await form.getByRole("button").click();
		await expect(page.getByRole("status")).toBeVisible({ timeout: 15_000 });
		const sql = testDb();
		try {
			const [row] = await sql<{ withheld: boolean; locale: string }[]>`
				SELECT p.withheld_at IS NOT NULL AS withheld, r.locale
				FROM directory.practitioners p
				JOIN directory.removal_requests r ON r.practitioner_id = p.id
				WHERE p.id = ${practitionerId}
			`;
			expect(row).toEqual({ withheld: true, locale: "fr-BE" });
		} finally {
			await sql.end();
		}
	});
});

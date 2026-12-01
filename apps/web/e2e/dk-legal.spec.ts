import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/**
 * The institutional pages of the Danish market (`/dk`), written for Danish law, and its objection
 * form. The e2e server sets no LEGAL_* variable: every fact is a placeholder.
 */
const PAGES = [
	"/dk/juridisk-information",
	"/dk/privatliv",
	"/dk/vilkaar",
	"/dk/tilgaengelighed",
	"/dk/data",
] as const;

/** The credit the Medicines Agency's permission asks for (adapter `denmark.registries`). */
const CREDIT = "Kilde: Lægemiddelstyrelsen";
/** The permission, word for word, as the agency's copyright page gives it. */
const PERMISSION =
	"Du må gerne anvende og citere indhold fra vores hjemmeside og publikationer m.m., hvis du udtrykkeligt angiver Lægemiddelstyrelsen som kilde.";

for (const path of PAGES) {
	test(`${path} answers 200 in Danish with no axe violations, without another market's law`, async ({
		page,
	}) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "da-DK");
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
			"IMY",
			"Autoriteit Persoonsgegevens",
			"Open Government Licence",
			"personopplysningsloven",
		]) {
			expect(text, `${path} mentions ${foreign}`).not.toContain(foreign);
		}
		expect(await axeViolations(page)).toEqual([]);
		await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /^index/);
	});
}

test("the legal notice cites section 7 of the E-Commerce Act, its facts as placeholders", async ({
	page,
}) => {
	await page.goto("/dk/juridisk-information");
	await expect(page.getByText(/e-handelslovens § 7/).first()).toBeVisible();
	await expect(page.getByText(/markedsføringsloven/).first()).toBeVisible();
	await expect(page.getByText("{{PUBLISHER_NAME}}", { exact: true }).first()).toBeVisible();
	// A draft, for the owner's and a Danish lawyer's review.
	await expect(page.getByText(/advokat med beskikkelse i Danmark/).first()).toBeVisible();
});

test("the privacy notice names Datatilsynet and leaves the pharmacists out", async ({ page }) => {
	await page.goto("/dk/privatliv");
	await expect(page.getByText(/databeskyttelsesloven/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: "Datatilsynet" }).first()).toHaveAttribute(
		"href",
		/datatilsynet\.dk/,
	);
	await expect(page.getByText(/Carl Jacobsens Vej 35, 2500 Valby/).first()).toBeVisible();
	await expect(page.getByText(/farmaceut, der har apoteksbevillingen/).first()).toBeVisible();
	await expect(page.getByText(/Det Europæiske Økonomiske Samarbejdsområde/).first()).toBeVisible();
});

test("the privacy notice and the data page credit the Medicines Agency as it asks", async ({
	page,
}) => {
	for (const path of ["/dk/privatliv", "/dk/data"]) {
		await page.goto(path);
		await expect(page.getByText(CREDIT, { exact: true }).first()).toBeVisible();
	}
});

test("the data page quotes the permission, links its terms and the list, and dates the list", async ({
	page,
}) => {
	await page.goto("/dk/data");
	await expect(page.getByText(PERMISSION).first()).toBeVisible();
	await expect(
		page.getByRole("link", { name: /Lægemiddelstyrelsens vilkår om ophavsret/ }).first(),
	).toHaveAttribute("href", "https://laegemiddelstyrelsen.dk/da/om/ophavsret-og-logo/");
	await expect(
		page.getByRole("link", { name: /Listen over receptekspederende enheder/ }).first(),
	).toHaveAttribute("href", "https://laegemiddelstyrelsen.dk/da/apoteker/apoteker/");
	// The online-only pharmacies are left out, and said so; SOR is named as not open yet.
	await expect(page.getByText(/netapotekerne/).first()).toBeVisible();
	await expect(page.getByText(/Sundhedsvæsenets Organisationsregister/).first()).toBeVisible();
	// The fixture page dates its list 1 October 2026.
	await expect(page.getByText("Dato for styrelsens liste").first()).toBeVisible();
	await expect(page.getByText(/1\. oktober 2026/).first()).toBeVisible();
	await expect(page.locator("#remove form")).toBeVisible();
});

test("the accessibility statement is voluntary and links Digitaliseringsstyrelsen", async ({
	page,
}) => {
	await page.goto("/dk/tilgaengelighed");
	await expect(page.getByText(/frivillig/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /digst\.dk/ })).toHaveAttribute("href", /digst\.dk/);
});

test.describe("the Danish objection form", () => {
	const nationalId = String(5000 + Math.floor(Math.random() * 4000));
	const slug = `indsigelse-eksempel-ap${nationalId}`;
	let practitionerId = 0;

	test.beforeAll(async () => {
		const sql = testDb();
		try {
			const [row] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, slug, indexable)
				VALUES ('DK', 'DK-LMST', ${nationalId}, '', 'Indsigelse Eksempel', '', 'Indsigelse Eksempel',
					'DK_PHARMACY', ${slug}, false)
				ON CONFLICT (country, id_scheme, national_id) DO NOTHING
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

	test("withholds a page found by its address, answering in Danish", async ({ page }) => {
		// A client of its own: the public forms' rate limit is per client (5 an hour), and the other
		// markets' objection specs use 10.77, 10.92 to 10.97, 10.166 to 10.177 or the default client.
		await page.setExtraHTTPHeaders({
			"x-forwarded-for": `10.178.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
		});
		await page.goto("/dk/data#remove");
		const form = page.locator("#remove form");
		await form.getByRole("textbox").first().fill(`https://apercura.org/dk/virksomhed/${slug}`);
		await form.getByLabel(/e-mail/i).fill("indsigelse@example.test");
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
			expect(row).toEqual({ withheld: true, locale: "da-DK" });
		} finally {
			await sql.end();
		}
	});
});

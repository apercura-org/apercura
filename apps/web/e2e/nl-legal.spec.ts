import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/**
 * The institutional pages of the Dutch market (`/nl`), written for Dutch law, and its objection
 * form. The e2e server sets no LEGAL_* variable: every fact is a placeholder.
 */
const PAGES = [
	"/nl/juridische-informatie",
	"/nl/privacy",
	"/nl/voorwaarden",
	"/nl/toegankelijkheid",
	"/nl/gegevens",
] as const;

/** Each source's credit, word for word (adapter `netherlands.registries`). */
const REGISTER =
	"Register van gevestigde apothekers: Inspectie Gezondheidszorg en Jeugd (IGJ), CC0 1.0; bewerkt door Apercura";
const HOSPITALS = "Bron: VZinfo.nl, RIVM";
const POSTS = "Bron: VZinfo.nl, RIVM (gebaseerd op de Benchmark huisartsenspoedposten van InEen)";
const PLACES = "Provincies en gemeenten: Bron: CBS, CC BY 4.0";

for (const path of PAGES) {
	test(`${path} answers 200 in Dutch with no axe violations, without another market's law`, async ({
		page,
	}) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "nl-NL");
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
			"Datatilsynet",
			"Open Government Licence",
		]) {
			expect(text, `${path} mentions ${foreign}`).not.toContain(foreign);
		}
		expect(await axeViolations(page)).toEqual([]);
		await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /^index/);
	});
}

test("the legal notice cites article 3:15d of the Civil Code, its facts as placeholders", async ({
	page,
}) => {
	await page.goto("/nl/juridische-informatie");
	await expect(page.getByText(/3:15d/).first()).toBeVisible();
	await expect(page.getByText(/Geneesmiddelenwet/).first()).toBeVisible();
	await expect(page.getByText("{{PUBLISHER_NAME}}", { exact: true }).first()).toBeVisible();
});

test("the privacy notice names the Autoriteit Persoonsgegevens and leaves the pharmacists out", async ({
	page,
}) => {
	await page.goto("/nl/privacy");
	await expect(page.getByText(/UAVG/).first()).toBeVisible();
	await expect(
		page.getByRole("link", { name: /Autoriteit Persoonsgegevens/ }).first(),
	).toHaveAttribute("href", /autoriteitpersoonsgegevens\.nl/);
	await expect(page.getByText(/Postbus 93374, 2509 AJ Den Haag/).first()).toBeVisible();
	await expect(page.getByText(/BIG/).first()).toBeVisible();
	await expect(page.getByText(/Europese Economische Ruimte/).first()).toBeVisible();
});

test("the privacy notice and the data page credit every source word for word", async ({ page }) => {
	for (const path of ["/nl/privacy", "/nl/gegevens"]) {
		await page.goto(path);
		await expect(page.getByText(REGISTER, { exact: true }).first()).toBeVisible();
		await expect(page.getByText(HOSPITALS, { exact: true }).first()).toBeVisible();
		await expect(page.getByText(POSTS, { exact: true }).first()).toBeVisible();
		await expect(page.getByText(PLACES, { exact: true }).first()).toBeVisible();
	}
});

test("the data page links the licence and the register, and says what is kept", async ({
	page,
}) => {
	await page.goto("/nl/gegevens");
	await expect(page.getByRole("link", { name: /CC0 1\.0/ }).first()).toHaveAttribute(
		"href",
		"https://creativecommons.org/publicdomain/zero/1.0/deed.nl",
	);
	await expect(page.getByRole("link", { name: /igj\.nl/ }).first()).toHaveAttribute(
		"href",
		/igj\.nl/,
	);
	await expect(page.getByText(/Caribisch Nederland/).first()).toBeVisible();
	await expect(page.locator("#remove form")).toBeVisible();
});

test("the data page names RIVM's map of GP out-of-hours posts and quotes VZinfo.nl's terms", async ({
	page,
}) => {
	await page.goto("/nl/gegevens");
	await expect(page.getByText("Locaties huisartsenspoedposten 2025").first()).toBeVisible();
	await expect(
		page
			.getByText(
				/Informatie uit VZinfo\.nl is vrij te gebruiken mits duidelijk wordt verwezen naar deze site\./,
			)
			.first(),
	).toBeVisible();
	// Its terms link VZinfo.nl's own page, the hospitals' the workbook's.
	await expect(page.locator('a[href="https://www.vzinfo.nl/over"]').first()).toBeVisible();
	await expect(page.getByText(/Huisartsenposten, open in de avond/).first()).toBeVisible();
	await expect(page.getByText(/huisartsenpost-voorbeeld-h9901/).first()).toBeVisible();
});

test("the accessibility statement is voluntary and links digitoegankelijk.nl", async ({ page }) => {
	await page.goto("/nl/toegankelijkheid");
	await expect(page.getByText(/vrijwillig/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /digitoegankelijk\.nl/ })).toHaveAttribute(
		"href",
		/digitoegankelijk\.nl/,
	);
});

test.describe("the Dutch objection form", () => {
	const nationalId = `99${String(Math.floor(Math.random() * 1e10)).padStart(10, "0")}`;
	const slug = `bezwaar-voorbeeld-a${nationalId}`;
	let practitionerId = 0;

	test.beforeAll(async () => {
		const sql = testDb();
		try {
			const [row] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, slug, indexable)
				VALUES ('NL', 'NL-KVK', ${nationalId}, '', 'Bezwaar Voorbeeld', '', 'Bezwaar Voorbeeld',
					'NL_PHARMACY', ${slug}, false)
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

	test("withholds a page found by its address, answering in Dutch", async ({ page }) => {
		// A client of its own: the public forms' rate limit is per client (5 an hour), and the other
		// markets' objection specs use 10.77, 10.92 to 10.97, 10.166 to 10.175 or the default client.
		await page.setExtraHTTPHeaders({
			"x-forwarded-for": `10.176.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
		});
		await page.goto("/nl/gegevens#remove");
		const form = page.locator("#remove form");
		await form.getByRole("textbox").first().fill(`https://apercura.org/nl/zorglocatie/${slug}`);
		await form.getByLabel(/e-mail/i).fill("bezwaar@example.test");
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
			expect(row).toEqual({ withheld: true, locale: "nl-NL" });
		} finally {
			await sql.end();
		}
	});
});

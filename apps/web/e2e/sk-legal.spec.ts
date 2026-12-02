import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/**
 * The institutional pages of the Slovak market (`/sk`), written for Slovak law, and its objection
 * form. The e2e server sets no LEGAL_* variable: every fact is a placeholder.
 */
const PAGES = [
	"/sk/pravne-informacie",
	"/sk/ochrana-osobnych-udajov",
	"/sk/podmienky-pouzivania",
	"/sk/pristupnost",
	"/sk/udaje",
] as const;

/** The credits of the two regions' registers (adapter `slovakia.registries`). */
const BBSK_CREDIT =
	"Zdroj: Banskobystrický samosprávny kraj, eVÚC – Register zdravotníctva (CC BY)";
const TTSK_CREDIT = "Zdroj: Trnavský samosprávny kraj, eVÚC (CC BY 4.0)";

for (const path of PAGES) {
	test(`${path} answers 200 in Slovak with no axe violations, without another market's law`, async ({
		page,
	}) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "sk-SK");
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
			"ÚOOÚ ČR",
			"zákon č. 110/2019 Sb.",
		]) {
			expect(text, `${path} mentions ${foreign}`).not.toContain(foreign);
		}
		expect(await axeViolations(page)).toEqual([]);
		await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /^index/);
	});
}

test("the legal notice cites § 4 of the Electronic Commerce Act, its facts as placeholders", async ({
	page,
}) => {
	await page.goto("/sk/pravne-informacie");
	await expect(page.getByText(/§ 4 zákona č\. 22\/2004 Z\. z\./).first()).toBeVisible();
	await expect(page.getByText(/zákonom č\. 147\/2001 Z\. z\. o reklame/).first()).toBeVisible();
	await expect(page.getByText("{{PUBLISHER_NAME}}", { exact: true }).first()).toBeVisible();
	// Only two of the eight regions, and a draft for the owner's and a Slovak lawyer's review.
	await expect(page.getByText(/len dva z ôsmich krajov/).first()).toBeVisible();
	await expect(page.getByText(/advokát oprávnený pôsobiť na Slovensku/).first()).toBeVisible();
});

test("the privacy notice names the ÚOOÚ and leaves people out of the pages", async ({ page }) => {
	await page.goto("/sk/ochrana-osobnych-udajov");
	await expect(page.getByText(/zákona č\. 18\/2018 Z\. z\./).first()).toBeVisible();
	await expect(
		page.getByRole("link", { name: /Úrad na ochranu osobných údajov SR/ }).first(),
	).toHaveAttribute("href", /dataprotection\.gov\.sk/);
	await expect(page.getByText(/Hraničná 12, 820 07 Bratislava 27/).first()).toBeVisible();
	// The professional representative, mobile numbers and e-mails are never read.
	await expect(
		page.getByText(/odborný zástupca a iné menovite uvedené osoby/).first(),
	).toBeVisible();
	// The facilities named after their doctor: the legitimate-interest assessment and article 14.
	await expect(page.getByText(/Posúdenie oprávneného záujmu/).first()).toBeVisible();
	await expect(page.getByText(/čl\. 14 ods\. 5 písm\. b\)/).first()).toBeVisible();
	await expect(page.getByText(/Európskom hospodárskom priestore/).first()).toBeVisible();
});

test("the privacy notice and the data page credit both regions", async ({ page }) => {
	for (const path of ["/sk/ochrana-osobnych-udajov", "/sk/udaje"]) {
		await page.goto(path);
		await expect(page.getByText(BBSK_CREDIT, { exact: true }).first()).toBeVisible();
		await expect(page.getByText(TTSK_CREDIT, { exact: true }).first()).toBeVisible();
	}
});

test("the data page says which regions are covered, links the layers and dates Trnava's", async ({
	page,
}) => {
	await page.goto("/sk/udaje");
	await expect(page.getByText(/Len dva svoj register zverejňujú/).first()).toBeVisible();
	await expect(
		page.getByText(/Banskobystrický samosprávny kraj: jeho zdravotnícke/).first(),
	).toBeVisible();
	// The six other regions, named.
	for (const region of ["Bratislavský kraj", "Košický kraj", "Prešovský kraj", "Žilinský kraj"]) {
		await expect(page.getByText(new RegExp(`Zatiaľ nepokryté: .*${region}`)).first()).toBeVisible();
	}
	await expect(
		page.getByRole("link", { name: /Zdravotnícke zariadenia v TTSK/ }).first(),
	).toHaveAttribute("href", /217f47baebc64d4398db32cd4a281cca/);
	// The fixtures date Trnava's facilities 3 August 2023.
	await expect(
		page.getByText("Dátum údajov o zariadeniach Trnavského kraja").first(),
	).toBeVisible();
	await expect(page.getByText(/2023/).first()).toBeVisible();
	await expect(page.locator("#remove form")).toBeVisible();
});

test.describe("the Slovak objection form", () => {
	const nationalId = String(70000 + Math.floor(Math.random() * 9000));
	const slug = `namietka-priklad-tl${nationalId}`;
	let practitionerId = 0;

	test.beforeAll(async () => {
		const sql = testDb();
		try {
			const [row] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, slug, indexable)
				VALUES ('SK', 'SK-TTSK-LEK', ${nationalId}, '', 'Námietka Príklad', '', 'Námietka Príklad',
					'SK_PHARMACY', ${slug}, false)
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

	test("withholds a page found by its address, answering in Slovak", async ({ page }) => {
		// A client of its own: the public forms' rate limit is per client (5 an hour), and the other
		// markets' objection specs use 10.77, 10.92 to 10.97, 10.166 to 10.178 or the default client.
		await page.setExtraHTTPHeaders({
			"x-forwarded-for": `10.179.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
		});
		await page.goto("/sk/udaje#remove");
		const form = page.locator("#remove form");
		await form.getByRole("textbox").first().fill(`https://apercura.org/sk/zariadenie/${slug}`);
		await form.getByLabel(/e-mail/i).fill("namietka@example.test");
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
			expect(row).toEqual({ withheld: true, locale: "sk-SK" });
		} finally {
			await sql.end();
		}
	});
});

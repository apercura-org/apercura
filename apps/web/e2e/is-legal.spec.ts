import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/**
 * The institutional pages of the Icelandic market (`/is`), written for Icelandic law, and its
 * objection form. The e2e server sets no LEGAL_* variable: every fact is a placeholder.
 */
const PAGES = [
	"/is/lagalegar-upplysingar",
	"/is/personuvernd",
	"/is/skilmalar",
	"/is/adgengi",
	"/is/gogn",
] as const;

/** The credit the Medicines Agency's disclaimer asks for (adapter `iceland.registries`). */
const CREDIT = "Heimild: Lyfjastofnun, island.is/s/lyfjastofnun/apotek";
/** The permission, word for word, as the agency's legal disclaimer gives it. */
const PERMISSION =
	"Heimilt er að endurnýta upplýsingar sem koma fram á vefsvæði Lyfjastofnunar svo framarlega sem vísað er í heimildir á viðeigandi undirsíður.";

for (const path of PAGES) {
	test(`${path} answers 200 in Icelandic with no axe violations, without another market's law`, async ({
		page,
	}) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "is-IS");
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
			"databeskyttelsesloven",
			"Lægemiddelstyrelsen",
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

test("the legal notice cites the Act on Electronic Commerce, its facts as placeholders", async ({
	page,
}) => {
	await page.goto("/is/lagalegar-upplysingar");
	await expect(page.getByText(/lög nr\. 30\/2002/).first()).toBeVisible();
	await expect(page.getByText(/lög nr\. 57\/2005/).first()).toBeVisible();
	await expect(page.getByText("{{PUBLISHER_NAME}}", { exact: true }).first()).toBeVisible();
	// A draft, for the owner's and an Icelandic lawyer's review.
	await expect(page.getByText(/Lögmaður með réttindi á Íslandi/).first()).toBeVisible();
});

test("the privacy notice names Persónuvernd and leaves the pharmacists out", async ({ page }) => {
	await page.goto("/is/personuvernd");
	await expect(page.getByText(/lögum nr\. 90\/2018/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: "Persónuvernd" }).first()).toHaveAttribute(
		"href",
		/personuvernd\.is/,
	);
	await expect(page.getByText(/lyfsöluleyfishafi/).first()).toBeVisible();
	await expect(page.getByText(/Evrópska efnahagssvæðisins/).first()).toBeVisible();
});

test("the privacy notice and the data page cite the Medicines Agency's subpages as it asks", async ({
	page,
}) => {
	for (const path of ["/is/personuvernd", "/is/gogn"]) {
		await page.goto(path);
		await expect(page.getByText(CREDIT, { exact: true }).first()).toBeVisible();
	}
});

test("the data page quotes the permission and links its terms and both lists", async ({ page }) => {
	await page.goto("/is/gogn");
	await expect(page.getByText(PERMISSION).first()).toBeVisible();
	await expect(
		page.getByRole("link", { name: /Lagalegur fyrirvari Lyfjastofnunar/ }).first(),
	).toHaveAttribute("href", "https://island.is/s/lyfjastofnun/lagalegur-fyrirvari");
	await expect(
		page.getByRole("link", { name: /Listinn yfir öll apótek og lyfsölur/ }).first(),
	).toHaveAttribute("href", "https://island.is/s/lyfjastofnun/apotek");
	await expect(
		page.getByRole("link", { name: /Listinn yfir læknastöðvar/ }).first(),
	).toHaveAttribute("href", "https://island.is/s/lyfjastofnun/laeknastodvar");
	// What is left out, and why: no open list of the other places of care.
	await expect(page.getByText(/heilsugæslustöðvar/).first()).toBeVisible();
	await expect(page.locator("#remove form")).toBeVisible();
});

test("the accessibility statement is voluntary and links Digital Iceland", async ({ page }) => {
	await page.goto("/is/adgengi");
	await expect(page.getByText(/valfrjáls/).first()).toBeVisible();
	await expect(page.getByRole("link", { name: /Stafrænt Ísland/ })).toHaveAttribute(
		"href",
		/island\.is/,
	);
});

test.describe("the Icelandic objection form", () => {
	const nationalId = Math.floor(Math.random() * 0xffffffffff)
		.toString(16)
		.padStart(10, "0");
	const slug = `andmaeli-daemi-a${nationalId}`;
	let practitionerId = 0;

	test.beforeAll(async () => {
		const sql = testDb();
		try {
			const [row] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, slug, indexable)
				VALUES ('IS', 'IS-APOTEK', ${nationalId}, '', 'Andmæli Dæmi', '', 'Andmæli Dæmi',
					'IS_PHARMACY', ${slug}, false)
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

	test("withholds a page found by its address, answering in Icelandic", async ({ page }) => {
		// A client of its own: the public forms' rate limit is per client (5 an hour), and the other
		// markets' objection specs use 10.77, 10.92 to 10.97, 10.166 to 10.179 or the default client.
		await page.setExtraHTTPHeaders({
			"x-forwarded-for": `10.181.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
		});
		await page.goto("/is/gogn#remove");
		const form = page.locator("#remove form");
		await form.getByRole("textbox").first().fill(`https://apercura.org/is/starfsstod/${slug}`);
		await form.getByLabel(/netfang/i).fill("andmaeli@example.test");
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
			expect(row).toEqual({ withheld: true, locale: "is-IS" });
		} finally {
			await sql.end();
		}
	});
});

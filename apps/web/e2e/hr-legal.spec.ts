import { expect, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { testDb } from "./pro";

/**
 * The institutional pages of the Croatian market (`/hr`), written for Croatian law (the
 * Electronic Commerce Act, the GDPR and its implementing act), and its objection form. The e2e
 * server sets no LEGAL_* variable: every fact is a placeholder.
 */
const PAGES = [
	"/hr/impresum",
	"/hr/zastita-osobnih-podataka",
	"/hr/uvjeti-koristenja",
	"/hr/pristupacnost",
	"/hr/podaci",
] as const;

/** HZZO's open licence asks for this sentence; the pages add the date and the address. */
const HZZO = "Sadrži informacije tijela javne vlasti u skladu s Otvorenom dozvolom";

/** GeoNames' credit (adapter `croatia.registries`). */
const GEONAMES = "GeoNames, geonames.org (CC BY 4.0)";

/** Other markets' law and registers, which a Croatian page never cites. */
const FOREIGN = [
	"LCEN",
	"CNIL",
	"RGAA",
	"Pro Santé Connect",
	"RPPS",
	"DSGVO",
	"ICO",
	"HDS",
	"Open Government Licence",
	"OGL",
	"NRPZS",
	"ZZZS",
	"GURS",
	"ZEPT",
	"Informacijski pooblaščenec",
	"LOPDGDD",
	"Garante per la protezione",
	"E-Commerce-Gesetz",
];

for (const path of PAGES) {
	test(`${path} answers 200 in Croatian with no axe violations, without another market's law`, async ({
		page,
	}) => {
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		await expect(page.locator("main h1")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute("lang", "hr-HR");
		const text = ((await page.locator("main").textContent()) ?? "").replace(/\s+/g, " ");
		for (const foreign of FOREIGN) {
			expect(text, `${path} mentions ${foreign}`).not.toContain(foreign);
		}
		expect(await axeViolations(page)).toEqual([]);
		await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", /^index/);
	});
}

test("the legal notice shows its facts as placeholders until they are configured", async ({
	page,
}) => {
	await page.goto("/hr/impresum");
	await expect(page.getByText("{{PUBLISHER_NAME}}", { exact: true }).first()).toBeVisible();
});

test("the privacy notice and the data page credit both sources, HZZO's with its date and address", async ({
	page,
}) => {
	for (const path of ["/hr/zastita-osobnih-podataka", "/hr/podaci"]) {
		await page.goto(path);
		await expect(
			page
				.getByText(new RegExp(`^${HZZO}, \\d{2}\\. \\d{2}\\. \\d{4}\\., https://hzzo\\.hr/`))
				.first(),
		).toBeVisible();
		await expect(page.getByText(GEONAMES, { exact: true }).first()).toBeVisible();
	}
	// Each source has its own credit line, each HZZO list dated by its own data (#292): the nine
	// lists, GeoNames, and the DGU's addresses and Zagreb's districts that place Zagreb's streets.
	await page.goto("/hr/zastita-osobnih-podataka");
	await expect(page.locator("#sources [data-attribution]")).toHaveCount(12);
	await expect(
		page
			.getByText(/Otvorenom dozvolom, \d{2}\. \d{2}\. \d{4}\., https:\/\/geoportal\.dgu\.hr\//)
			.first(),
	).toBeVisible();
	// The private practices named after their holders are covered, and can be objected to.
	await expect(page.getByRole("heading", { name: /privatnim praksama/ })).toBeVisible();
	await page.goto("/hr/podaci");
	await expect(
		page.getByRole("link", { name: /dentalne zdravstvene zaštite/ }).first(),
	).toHaveAttribute("href", /hzzo\.hr\//);
	// The lists of institutions are sources too, and their kinds are listed.
	for (const list of [
		/specijalističko-konzilijarne zdravstvene zaštite s adresama/,
		/zdravstvenih njega/,
		/laboratorijske dijagnostike/,
		/ugovorenih ljekarni/,
		/Adresar bolnica/,
	]) {
		await expect(page.getByRole("link", { name: list }).first()).toHaveAttribute(
			"href",
			/hzzo\.hr\//,
		);
	}
	await expect(page.getByText("Zdravstvena njega u kući", { exact: true })).toBeVisible();
	// The licence asks for the changes to be marked.
	await expect(
		page.getByRole("link", { name: /Otvorena dozvola|otvorena dozvola/i }).first(),
	).toHaveAttribute("href", /hzzo\.hr\/pravo-na-pristup-informacijama\/otvorena-dozvola/);
	await expect(page.locator("#remove form")).toBeVisible();
});

test.describe("the Croatian objection form", () => {
	const nationalId = String(Math.floor(Math.random() * 900_000) + 9_000_000);
	const slug = `ana-prigovor-primjer-hr${nationalId}`;
	let practitionerId = 0;

	test.beforeAll(async () => {
		const sql = testDb();
		try {
			const [row] = await sql<{ id: number }[]>`
				INSERT INTO directory.practitioners (country, id_scheme, national_id, first_name, last_name,
					first_name_source, last_name_source, profession_code, listing_slug, slug, indexable)
				VALUES ('HR', 'HR-HZZO', ${nationalId}, 'Ana', 'Prigovor Primjer', 'ANA',
					'PRIGOVOR PRIMJER', 'HR_FAMILY_DOCTOR', 'obiteljska-medicina', ${slug}, false)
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

	test("withholds a page found by its address, answering in Croatian", async ({ page }) => {
		// A client of its own: the public forms' rate limit is per client, and the other markets'
		// objection specs share the default one. 10.245.x.y is this spec's range.
		await page.setExtraHTTPHeaders({
			"x-forwarded-for": `10.245.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
		});
		await page.goto("/hr/podaci#remove");
		const form = page.locator("#remove form");
		await form.getByRole("textbox").first().fill(`https://apercura.org/hr/lijecnik/${slug}`);
		await form.getByLabel(/e-pošt|e-mail/i).fill("prigovor@example.test");
		// React Aria draws the box over the native input.
		await form.getByRole("checkbox").check({ force: true });
		await form.getByRole("button").click();
		await expect(page.getByRole("status")).toBeVisible();
		const sql = testDb();
		try {
			const [row] = await sql<{ withheld: boolean; locale: string }[]>`
				SELECT p.withheld_at IS NOT NULL AS withheld, r.locale
				FROM directory.practitioners p
				JOIN directory.removal_requests r ON r.practitioner_id = p.id
				WHERE p.id = ${practitionerId}
			`;
			expect(row).toEqual({ withheld: true, locale: "hr-HR" });
		} finally {
			await sql.end();
		}
	});
});

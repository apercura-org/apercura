import { expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { sitemapOf } from "./sitemap-chunks";

/*
 * Cyprus's pharmacies on duty (/cy/diimerevonta-farmakeia) against the SYNTHETIC rota of
 * packages/etl/fixtures/cy (`bun run etl:cy … && bun run etl:duty --source-dir
 * packages/etl/fixtures/cy --offline --as-of 2026-12-14`): fictitious pharmacies, never real
 * data. The test server's duty clock is pinned at 18:00 in Nicosia on Monday 14 December 2026
 * (`DUTY_TEST_NOW`, playwright.config.ts), inside that day's duty (13:30–22:00); a test moves it
 * with the `x-apercura-duty-now` header. The pages are read without JavaScript: they are
 * server-rendered for each request and need none.
 */

const HUB = "/cy/diimerevonta-farmakeia";
const NICOSIA = `${HUB}/eparchia-lefkosias`;
const STROVOLOS = `${NICOSIA}/strovolos`;
/** A community of the census with no pharmacy on the rota. */
const AGLANTZIA = `${NICOSIA}/aglantzia`;
/** Monday's pharmacy on duty in Strovolos, and Tuesday's, with their pages. */
const MONDAY_PHARMACY = "/cy/monada/farmakeio-odos-ypodeigmatos-108-strovolos-f209";
const TUESDAY_PHARMACY = "/cy/monada/farmakeio-leof-ypodeigmatos-5-kat-2-strovolos-f102";
const DUTY_NOW = "x-apercura-duty-now";
/** 10:00 in Nicosia on Monday 14 December 2026: before that day's duty. */
const MORNING = "2026-12-14T08:00:00Z";

test.use({ locale: "el-CY", javaScriptEnabled: false });

const robotsOf = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

const graphOf = async (page: Page) =>
	(await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(
		(text) => JSON.parse(text)["@graph"] as Record<string, unknown>[],
	);

// axe runs in the page: these audits keep JavaScript, the page needs none.
test.describe("accessibility", () => {
	test.use({ javaScriptEnabled: true });
	for (const path of [HUB, NICOSIA, STROVOLOS, AGLANTZIA]) {
		test(`${path} answers 200 in Greek with no axe violations, in both themes`, async ({
			page,
		}) => {
			const response = await page.goto(path);
			expect(response?.status()).toBe(200);
			// Who is on duty is the request's: a shared cache keeps it a minute, never stale.
			expect(response?.headers()["cache-control"]).toBe("public, max-age=0, s-maxage=60");
			await expect(page.locator("html")).toHaveAttribute("lang", "el-CY");
			await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
			expect(await axeViolations(page)).toEqual([]);
		});
	}
});

test("inside a duty: the pharmacy on duty now, its end, its call", async ({ page }) => {
	await page.goto(STROVOLOS);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		"Διημερεύοντα φαρμακεία: Στρόβολος",
	);
	// The notice first: call before going, the emergency numbers.
	await expect(page.getByText(/Τηλεφωνήστε στο φαρμακείο πριν πάτε/)).toContainText("112 ή 199");
	const now = page.getByRole("list", { name: "Διημερεύουν τώρα" });
	await expect(now.getByRole("listitem")).toHaveCount(1);
	await expect(now).toContainText("Έως τις 22:00");
	await expect(now).toContainText("Οδός Υποδείγματος 108, Στρόβολος");
	const call = now.getByRole("link", { name: /Κλήση 22 002008/ });
	await expect(call).toHaveAttribute("href", "tel:+35722002008");
	// A 44 px target.
	expect((await call.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
	// Its name links to its page.
	await expect(now.getByRole("link", { name: /Οδός Υποδείγματος 108/ })).toHaveAttribute(
		"href",
		MONDAY_PHARMACY,
	);
	await expect(robotsOf(page)).resolves.toMatch(/^index/);
});

test("outside a duty: none now, and when the next one starts", async ({ page }) => {
	await page.setExtraHTTPHeaders({ [DUTY_NOW]: MORNING });
	await page.goto(STROVOLOS);
	await expect(page.getByRole("list", { name: "Διημερεύουν τώρα" })).toHaveCount(0);
	await expect(
		page.getByText("Κανένα φαρμακείο εδώ δεν διημερεύει αυτή τη στιγμή", { exact: true }),
	).toBeVisible();
	await expect(
		page.getByText(/^Επόμενη εφημερία: .*14 Δεκεμβρίου, από τις 13:30\.$/),
	).toBeVisible();
	// Still indexed: a duty starts later today.
	await expect(robotsOf(page)).resolves.toMatch(/^index/);
});

test("the next 7 days, day by day, each pharmacy linked to its page", async ({ page }) => {
	await page.goto(STROVOLOS);
	await expect(page.getByRole("heading", { level: 2, name: "Οι επόμενες 7 ημέρες" })).toBeVisible();
	await expect(
		page.getByRole("heading", { level: 3, name: /^Σήμερα, Δευτέρα 14 Δεκεμβρίου$/ }),
	).toBeVisible();
	const tuesday = page.getByRole("list", { name: /^Αύριο, Τρίτη 15 Δεκεμβρίου$/ });
	await expect(tuesday).toContainText("13:30–22:00");
	const link = tuesday.getByRole("link", { name: /Λεωφ\. Υποδείγματος 5/ });
	await expect(link).toHaveAttribute("href", TUESDAY_PHARMACY);
	await link.click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Λεωφ\. Υποδείγματος 5/);
	// The pharmacy's own page: its duties, and the way back to every pharmacy on duty around it.
	await expect(page.getByRole("heading", { level: 2, name: "Εφημερίες" })).toBeVisible();
	await expect(page.getByText(/Τρίτη 15 Δεκεμβρίου · 13:30–22:00/)).toBeVisible();
	await expect(
		page.getByRole("link", { name: /^Διημερεύοντα φαρμακεία: Στρόβολος/ }),
	).toHaveAttribute("href", STROVOLOS);
});

test("the source, its hours and when the rota was last read", async ({ page }) => {
	await page.goto(STROVOLOS);
	await expect(
		page.getByRole("link", {
			name: /Κατάλογος Διημερευόντων Φαρμακείων: Φαρμακευτικές Υπηρεσίες, Υπουργείο Υγείας, CC BY 4\.0· με αλλαγές της Apercura/,
		}),
	).toHaveAttribute(
		"href",
		"https://www.data.gov.cy/el/dataset/katalogos-diimereyonton-farmakeion",
	);
	await expect(page.getByText(/Κ\.Δ\.Π\. 210\/2022/)).toBeVisible();
	await expect(page.locator("time[datetime]").first()).toHaveAttribute("datetime", /^2026-/);
});

test("a district lists its towns, the market its districts", async ({ page }) => {
	await page.goto(NICOSIA);
	const towns = page.getByRole("list", { name: "Ανά δήμο και κοινότητα" });
	await expect(towns.getByRole("link", { name: "Στρόβολος" })).toHaveAttribute("href", STROVOLOS);
	await expect(towns).toContainText("φαρμακείο σε εφημερία τώρα");
	await page.goto(HUB);
	await expect(
		page.getByRole("list", { name: "Ανά επαρχία" }).getByRole("link", { name: /Λευκωσίας/ }),
	).toHaveAttribute("href", NICOSIA);
});

test("a place without a duty in the days shown is not indexed and points to its district", async ({
	page,
}) => {
	const response = await page.goto(AGLANTZIA);
	expect(response?.status()).toBe(200);
	await expect(robotsOf(page)).resolves.toMatch(/noindex/);
	await expect(
		page.getByRole("heading", {
			name: "Κανένα φαρμακείο εδώ δεν διημερεύει τις επόμενες 7 ημέρες",
		}),
	).toBeVisible();
	await expect(
		page.getByRole("link", { name: /^Όλα τα φαρμακεία που διημερεύουν: Επαρχία Λευκωσίας/ }),
	).toHaveAttribute("href", NICOSIA);
});

test("answers 404 in a market without a rota, and for an unknown place", async ({ request }) => {
	for (const path of [
		"/fr/pharmacie-de-garde",
		"/de/apotheken-notdienst",
		"/gb/on-duty-pharmacies",
		`${NICOSIA}/no-such-place`,
		`${HUB}/no-such-district`,
	]) {
		expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
	}
});

test("describes its pharmacies as an ItemList of dated opening hours", async ({ page }) => {
	await page.goto(STROVOLOS);
	const graph = await graphOf(page);
	expect(graph.map((node) => node["@type"])).toEqual(
		expect.arrayContaining(["CollectionPage", "BreadcrumbList", "ItemList"]),
	);
	const list = graph.find((node) => node["@type"] === "ItemList") as {
		itemListElement: { item: Record<string, unknown> }[];
	};
	const monday = list.itemListElement[0]?.item;
	expect(monday).toMatchObject({
		"@type": "Pharmacy",
		url: expect.stringContaining(MONDAY_PHARMACY),
		telephone: "+35722002008",
		// Each of its duties in the days shown, dated.
		openingHoursSpecification: expect.arrayContaining([
			{
				"@type": "OpeningHoursSpecification",
				dayOfWeek: ["https://schema.org/Monday"],
				opens: "13:30",
				closes: "22:00",
				validFrom: "2026-12-14",
				validThrough: "2026-12-14",
			},
		]),
	});
	// Nothing a rota does not say: no rating, no review.
	expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|review/);
});

test("the sitemap lists the pages with a duty ahead, never the others", async ({ request }) => {
	const xml = await sitemapOf(request, "cy", "gardes");
	for (const path of [HUB, NICOSIA, STROVOLOS]) expect(xml).toContain(`${path}</loc>`);
	expect(xml).not.toContain(`${AGLANTZIA}</loc>`);
});

test("a search for a pharmacy on duty opens its page, without JavaScript", async ({ page }) => {
	await page.goto(
		`/cy/anazitisi?quoi=${encodeURIComponent("διημερεύοντα φαρμακεία")}&ou=${encodeURIComponent("Στρόβολος")}`,
	);
	await expect(page).toHaveURL(new RegExp(`${STROVOLOS}$`));
	await page.goto(`/cy/anazitisi?quoi=${encodeURIComponent("εφημερεύον φαρμακείο")}`);
	await expect(page).toHaveURL(new RegExp(`${HUB}$`));
});

test("the pharmacies' listings and the home link to the pharmacies on duty", async ({ page }) => {
	await page.goto("/cy/farmakeia/eparchia-lefkosias/strovolos");
	await expect(
		page.getByRole("link", { name: /^Διημερεύοντα φαρμακεία: Στρόβολος, σήμερα/ }),
	).toHaveAttribute("href", STROVOLOS);
	await page.goto("/cy/farmakeia");
	await expect(
		page.getByRole("link", { name: "Διημερεύοντα φαρμακεία, σήμερα και τις επόμενες 7 ημέρες" }),
	).toHaveAttribute("href", HUB);
	await page.goto("/cy");
	await expect(
		page.getByRole("link", { name: "Διημερεύοντα φαρμακεία, σήμερα και τις επόμενες 7 ημέρες" }),
	).toHaveAttribute("href", HUB);
});

/*
 * Spain: the city of Madrid's SYNTHETIC rota (packages/etl/fixtures/es, `bun run etl:es … && bun
 * run etl:duty --source es-madrid-guardias --source-dir packages/etl/fixtures/es --offline
 * --as-of 2026-12-14`). The clock, 17:00 in Madrid, is inside the anchor pharmacy's day
 * (09:30–23:00). Only the provinces a rota covers have pages.
 */
test.describe("Spain", () => {
	test.use({ locale: "es-ES" });
	const MADRID = "/es/farmacias-de-guardia/madrid/madrid";

	test("Madrid: on duty now, matched to its page by the Comunidad's number", async ({ page }) => {
		const response = await page.goto(MADRID);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "es-ES");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Farmacias de guardia en Madrid",
		);
		await expect(page.getByText(/Llame a la farmacia antes de ir/)).toContainText("112");
		const now = page.getByRole("list", { name: "De guardia ahora" });
		await expect(now.getByRole("listitem")).toHaveCount(2);
		await expect(now).toContainText("Hasta las 23:00");
		await expect(now.getByRole("link", { name: "Llamar al 910 000 003" })).toHaveAttribute(
			"href",
			"tel:+34910000003",
		);
		// The anchor's page, by the Comunidad's number; the pharmacy no page is at, its address.
		await expect(
			now.getByRole("link", { name: "Farmacia Paseo Prueba Supuesto 4, Madrid" }),
		).toHaveAttribute("href", "/es/centro/farmacia-ejemplo-mayor-1328900003");
		await expect(now).toContainText("Calle Inventada Inexistente, 99");
		// Its source, word for word.
		await expect(
			page.getByRole("link", {
				name: /Fuente: Ayuntamiento de Madrid, Farmacias de guardia \(Colegio Oficial de Farmacéuticos de Madrid\), CC BY 4\.0; con cambios de Apercura/,
			}),
		).toBeVisible();
		await expect(robotsOf(page)).resolves.toMatch(/^index/);
	});

	test("the sitemap lists Madrid's page, a province no rota covers answers 404", async ({
		request,
	}) => {
		expect(await sitemapOf(request, "es", "gardes")).toContain(`${MADRID}</loc>`);
		for (const path of [
			"/es/farmacias-de-guardia/valencia",
			"/es/farmacias-de-guardia/valencia/valencia",
		]) {
			expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
		}
	});
});

/*
 * Italy: Florence's SYNTHETIC rota (packages/etl/fixtures/it, `bun run etl:it … && bun run etl:duty
 * --source it-firenze-turni-farmacie --source-dir packages/etl/fixtures/it --offline --as-of
 * 2026-12-14`). The clock, 17:00 in Rome, is inside all three of that day's duties. Only the
 * provinces a rota covers have pages: South Tyrol's, whose service did not answer, is not read.
 */
test.describe("Italy", () => {
	test.use({ locale: "it-IT" });
	const FLORENCE = "/it/farmacie-di-turno/firenze/firenze";

	test("Florence: on duty now, matched to its page by the address", async ({ page }) => {
		const response = await page.goto(FLORENCE);
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "it-IT");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Farmacie di turno a Firenze");
		await expect(page.getByText(/Telefonate alla farmacia prima di andarci/)).toContainText("112");
		const now = page.getByRole("list", { name: "Di turno ora" });
		await expect(now.getByRole("listitem")).toHaveCount(3);
		await expect(now).toContainText("Fino alle 20:00");
		// The page at the rota's address; two pages at one address, and none, keep the address.
		await expect(
			now.getByRole("link", { name: "Farmacia Via della Prova 17R, Firenze" }),
		).toHaveAttribute("href", "/it/struttura/farmacia-prova-f9000017");
		await expect(now).toContainText("Piazza dei Gemelli 18, Firenze");
		await expect(now).toContainText("Via Inventata 99R, Firenze");
		await expect(now.getByRole("link", { name: /Piazza dei Gemelli/ })).toHaveCount(0);
		// Its source, word for word.
		await expect(
			page.getByRole("link", {
				name: /Fonte: Comune di Firenze, Direzione Servizi Sociali, Turni Farmacie, CC BY 4\.0; con modifiche di Apercura/,
			}),
		).toBeVisible();
		await expect(robotsOf(page)).resolves.toMatch(/^index/);
	});

	test("the sitemap lists Florence's page, a province no rota covers answers 404", async ({
		request,
	}) => {
		expect(await sitemapOf(request, "it", "gardes")).toContain(`${FLORENCE}</loc>`);
		for (const path of ["/it/farmacie-di-turno/bolzano", "/it/farmacie-di-turno/bolzano/bolzano"]) {
			expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
		}
	});
});

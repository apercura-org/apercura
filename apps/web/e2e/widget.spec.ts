import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import { capture, ownClientAddress, panel } from "./booking-helpers";
import { refreshNextFree } from "./booking-seed";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * The button and the card a practitioner puts on their own site: copied from the share kit, then
 * pasted in a page of another site whose styles get in the way. What they show and load, where
 * they lead, that booking itself is never framed, and that the card is the only thing another
 * site may frame. A fictitious practitioner of the fixtures that no other spec uses.
 */

const PRACTITIONER = { rpps: "19999991078", slug: "hugo-essaiah-19999991078" };
const PUBLIC = `/fr/praticien/${PRACTITIONER.slug}`;
const WIDGET = `/fr/widget/praticien/${PRACTITIONER.slug}`;

/** A site whose stylesheet breaks whatever it can reach. */
const HOSTILE_CSS = `
	a { display: none !important; color: #fefefe !important; background: #fff !important;
		font: 6px cursive !important; padding: 0 !important; opacity: 0.1 !important; }
	iframe { width: 40px !important; height: 20px !important; border: 9px solid red !important; }
`;

test.describe.configure({ mode: "serial" });

const sql = testDb();
let context: BrowserContext;
let page: Page;
let site: Server;
let siteOrigin = "";
let siteBody = "";
const snippets = { button: "", light: "", dark: "", auto: "" };

/** The page claimed and published, open every day from 08:00 to 19:00, its agenda too. */
async function seedOwnedPage(ownerEmail: string) {
	const [row] = await sql<{ id: number; siteId: number }[]>`
		SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
		WHERE p.national_id = ${PRACTITIONER.rpps}
	`;
	if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
	const organizationId = randomUUID();
	const day = [{ start: "08:00", end: "19:00" }];
	const week = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((weekday) => [weekday, day]));
	await sql.begin(async (tx) => {
		await tx`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, 'Hugo Essaiah', ${`widget-${organizationId}`})
		`;
		await tx`
			INSERT INTO directory.member (id, organization_id, user_id, role)
			SELECT ${randomUUID()}, ${organizationId}, id, 'owner' FROM directory."user"
			WHERE email = ${ownerEmail}
		`;
		await tx`
			UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
			WHERE id = ${row.id}
		`;
		await tx`
			INSERT INTO directory.practitioner_profiles (practitioner_id, published_at)
			VALUES (${row.id}, now())
		`;
		await tx`
			INSERT INTO directory.practitioner_opening_hours (practitioner_id, site_id, hours)
			VALUES (${row.id}, ${row.siteId}, ${tx.json(week)})
		`;
		const [calendar] = await tx<{ id: string }[]>`
			INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
				opened_at, min_notice_min, horizon_days, step_min, manual_validation,
				cancellation_cutoff_min, require_phone, ask_first_visit)
			VALUES (${organizationId}, ${row.id}, ${row.siteId}, 'Europe/Paris', 'open', now(), 60, 60,
				15, false, 1440, true, true)
			RETURNING id
		`;
		await tx`
			INSERT INTO care.appointment_types (organization_id, calendar_id, name, duration_min,
				audience, position, location, travel_min, service_area_codes)
			VALUES (${organizationId}, ${calendar?.id ?? ""}, 'Consultation', 15, 'all', 0, 'site', 0, '{}')
		`;
		await tx`
			INSERT INTO care.availability_rules (organization_id, calendar_id, weekday, start_time, end_time)
			SELECT ${organizationId}, ${calendar?.id ?? ""}, weekday, '08:00', '19:00'
			FROM generate_series(1, 7) AS weekday
		`;
		await tx`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
	});
}

/** Opens the other site with `body` in its page. */
async function openSite(visitor: Page, body: string) {
	siteBody = body;
	await visitor.goto(siteOrigin);
}

/** The card in the other site's page. */
const cardOf = (visitor: Page) =>
	visitor.frameLocator(`iframe[title="Dr Hugo Essaiah sur Apercura"]`).getByRole("main");

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	// Another site for the browser: 127.0.0.1, where the app is localhost.
	site = createServer((_request, response) => {
		response.setHeader("content-type", "text/html; charset=utf-8");
		response.end(
			`<!DOCTYPE html><html lang="fr"><head><title>Cabinet Essaiah</title><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width"><style>${HOSTILE_CSS}</style></head><body style="margin:0"><main><h1>Cabinet</h1>${siteBody}</main></body></html>`,
		);
	});
	await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
	siteOrigin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

	await resetPractitioner(PRACTITIONER.rpps);
	context = await browser.newContext({
		locale: "fr-FR",
		permissions: ["clipboard-read", "clipboard-write"],
	});
	page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: "Hugo Essaiah",
		baseURL: baseURL as string,
	});
	await seedOwnedPage(account.email);
	// The claim was written behind the server's back: the job expires the page it cached.
	refreshNextFree({ APP_URL: baseURL, ...E2E_BOOKING_ENV });
});

test.afterAll(async () => {
	await context?.close();
	await new Promise((resolve) => site.close(resolve));
	await resetPractitioner(PRACTITIONER.rpps);
	await sql.end();
});

test("the share kit gives both snippets, with what they show", async ({ baseURL }) => {
	test.setTimeout(120_000);
	// Through the navigation: the preview works under the policy of the page first opened.
	await page.goto("/fr/pro/page");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Partager", exact: true })
		.click();
	const button = page.getByRole("region", { name: "Le bouton" });
	const card = page.getByRole("region", { name: "La carte" });
	const copied = async (section: typeof button) => {
		await section.getByRole("button", { name: "Copier" }).click();
		await expect(section.getByRole("status")).toHaveText("Copié dans le presse-papiers.");
		return page.evaluate(() => navigator.clipboard.readText());
	};

	await expect(button.getByRole("link", { name: "Prendre rendez-vous" })).toHaveAttribute(
		"href",
		`${baseURL}${PUBLIC}?rdv=1`,
	);
	snippets.button = await copied(button);
	expect(snippets.button).toBe(await button.getByLabel("Code HTML du bouton").inputValue());

	const preview = card.frameLocator("iframe").getByRole("main");
	await expect(preview.getByRole("heading", { name: "Dr Hugo Essaiah" })).toBeVisible();
	await expect(card.getByRole("radio", { name: "Clair" })).toBeChecked();
	snippets.light = await copied(card);
	await card.getByRole("radio", { name: "Sombre" }).press("Space");
	await expect(preview.getByRole("heading", { name: "Dr Hugo Essaiah" })).toBeVisible();
	snippets.dark = await copied(card);
	await card.getByRole("radio", { name: "Comme l’appareil du visiteur" }).press("Space");
	snippets.auto = await copied(card);
	for (const theme of ["light", "dark", "auto"] as const) {
		expect(snippets[theme]).toContain(`src="${baseURL}${WIDGET}?theme=${theme}"`);
	}
	for (const snippet of Object.values(snippets)) {
		expect(snippet).not.toMatch(/<script|<img|on\w+=|utm_|allow/i);
	}

	await expectNoAxeViolations(page);
	const size = page.viewportSize();
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expectNoAxeViolations(page);
	await capture(page, "widget-share-button-mobile", button);
	await capture(page, "widget-share-card-mobile", card);
	if (size) await page.setViewportSize(size);
	await capture(page, "widget-share-button-desktop", button);
	await page.emulateMedia({ colorScheme: "dark" });
	await capture(page, "widget-share-card-desktop-dark", card);
	await page.emulateMedia({ colorScheme: "light" });
});

test("the button keeps its look on a hostile site and opens the booking panel", async ({
	page: visitor,
}) => {
	await openSite(visitor, snippets.button);
	const link = visitor.getByRole("link", { name: "Prendre rendez-vous" });
	await expect(link).toBeVisible();
	await expect(link).toHaveCSS("background-color", "rgb(15, 110, 99)");
	await expect(link).toHaveCSS("color", "rgb(255, 255, 255)");
	await expect(link).toHaveCSS("opacity", "1");
	expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	expect(await axeViolations(visitor)).toEqual([]);
	await link.click();
	await expect(panel(visitor)).toBeVisible();
	await expect(visitor).toHaveURL(new RegExp(`${PUBLIC}`));
});

test("the card shows the page's facts on another site, and loads nothing else", async ({
	page: visitor,
	context: visitors,
	baseURL,
}) => {
	const requests: string[] = [];
	visitor.on("request", (request) => requests.push(request.url()));
	await visitor.setViewportSize({ width: 320, height: 640 });
	await openSite(visitor, snippets.light);
	const card = cardOf(visitor);
	await expect(card.getByRole("heading", { name: "Dr Hugo Essaiah" })).toBeVisible();
	await expect(card.getByText("Médecin généraliste")).toBeVisible();
	await expect(card.getByText(/\d{5} \p{L}/u)).toBeVisible();
	await expect(card.getByText(/^\p{L}+di · 08:00–19:00$|^Dimanche · 08:00–19:00$/u)).toBeVisible();
	await expect(card.getByText("Prochain horaire libre")).toBeVisible();

	// The document of the site and the card's: no script, font, image or beacon, and no cookie.
	expect(requests).toEqual([`${siteOrigin}/`, `${baseURL}${WIDGET}?theme=light`]);
	expect(await visitors.cookies()).toEqual([]);

	for (const [theme, scheme, background] of [
		["light", "dark", "rgb(255, 255, 255)"],
		["dark", "light", "rgb(36, 38, 42)"],
		["auto", "dark", "rgb(36, 38, 42)"],
		["auto", "light", "rgb(255, 255, 255)"],
	] as const) {
		await visitor.emulateMedia({ colorScheme: scheme });
		await openSite(visitor, snippets[theme]);
		await expect(card.locator("xpath=..")).toHaveCSS("background-color", background);
		expect(await axeViolations(visitor), theme).toEqual([]);
		await visitor.emulateMedia({ colorScheme: scheme });
		// Everything fits the frame at 320 px: no bar either way.
		expect(
			await card.evaluate(() => {
				const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
				return [scrollWidth <= clientWidth, scrollHeight <= clientHeight];
			}),
		).toEqual([true, true]);
		await capture(visitor, `widget-card-${theme}-on-${scheme}`);
	}

	const link = card.getByRole("link", { name: "Prendre rendez-vous (ouvre un nouvel onglet)" });
	expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	const [tab] = await Promise.all([visitors.waitForEvent("page"), link.click()]);
	await expect(panel(tab)).toBeVisible();
	expect(new URL(tab.url()).pathname).toBe(PUBLIC);
	// The other site stays where it was, with its card.
	await expect(card.getByRole("heading", { name: "Dr Hugo Essaiah" })).toBeVisible();
});

test("no other page can be framed by another site, the booking one first", async ({
	page: visitor,
	request,
	baseURL,
}) => {
	for (const path of [PUBLIC, `${PUBLIC}?rdv=1`, "/fr/rdv", "/fr/pro/connexion", "/"]) {
		await openSite(
			visitor,
			`<iframe title="Page" src="${baseURL}${path}" style="width:300px!important;height:300px!important"></iframe>`,
		);
		await expect
			.poll(() => visitor.frames()[1]?.url(), { message: path })
			.toBe("chrome-error://chromewebdata/");
	}
	for (const path of [
		"/",
		"/fr",
		PUBLIC,
		"/fr/rdv",
		"/fr/pro/connexion",
		"/fr/widget/praticien",
		`${WIDGET}/signaler`,
		"/api/health",
		"/robots.txt",
	]) {
		const headers = (await request.get(path)).headers();
		expect(headers["x-frame-options"], path).toBe("DENY");
		if (path !== "/robots.txt") {
			expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
		}
	}
});

test("the card answers as the public page does, without a cookie, and leaves with it", async ({
	request,
}) => {
	const found = await request.get(WIDGET);
	expect(found.status()).toBe(200);
	const headers = found.headers();
	expect(headers["x-frame-options"]).toBeUndefined();
	expect(headers["content-security-policy"]).toBe(
		"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *",
	);
	expect(headers["cache-control"]).toBe((await request.get(PUBLIC)).headers()["cache-control"]);
	expect(headers["x-robots-tag"]).toBe("noindex");
	expect(headers["x-content-type-options"]).toBe("nosniff");
	expect(headers["set-cookie"]).toBeUndefined();
	expect(await found.text()).not.toMatch(/<script/i);

	// Another language of the market, the page's former address, and a page nobody claimed.
	const english = await request.get(WIDGET.replace("/fr/", "/fr-en/"));
	expect(await english.text()).toContain("Book an appointment");
	expect(english.headers()["x-frame-options"]).toBeUndefined();
	const moved = await request.get(WIDGET.replace("hugo-", "ancien-"), { maxRedirects: 0 });
	expect(moved.status()).toBe(308);
	expect(moved.headers().location).toBe(WIDGET);
	const unclaimed = await request.get("/fr/widget/praticien/ines-essaiai-19999991086");
	expect(unclaimed.status()).toBe(404);
	expect(await unclaimed.text()).not.toContain("Essaiai");
	expect(unclaimed.headers()["x-frame-options"]).toBeUndefined();

	// Removed by its owner: the card names nobody from the next request on.
	await page.goto("/fr/pro/page#editor-remove");
	await page.getByRole("button", { name: "Retirer ma page de l’annuaire" }).click();
	const dialog = page.getByRole("alertdialog", { name: "Retirer votre page de l’annuaire ?" });
	await dialog.getByText("Je comprends que ce contenu est supprimé").click();
	await dialog.getByRole("button", { name: "Retirer ma page", exact: true }).click();
	await expect(page.getByText("Votre page est retirée de l’annuaire")).toBeVisible();
	const gone = await request.get(WIDGET);
	expect(gone.status()).toBe(404);
	expect(await gone.text()).not.toContain("Essaiah");

	await openSite(page, snippets.light);
	await expect(cardOf(page).getByText("Cette page n’est pas disponible.")).toBeVisible();
	expect(await axeViolations(page)).toEqual([]);
	await page.goto("/fr/pro/partager");
	await expect(page.getByText(/Publiez d’abord votre page/)).toBeVisible();
	await expect(page.getByRole("region", { name: "La carte" })).toHaveCount(0);
});

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRACTICE_SITE_THEMES } from "@apercura/core/practice-site";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { ownClientAddress } from "./booking-helpers";
import { PRACTICE_SITES_URL, practiceSiteOrigin } from "./practice-site-env";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * A practice site, from the owner's editor at `/pro/site` to its visitors: prepared, previewed,
 * published on its own host and by path, downloaded and served by another web server, taken down.
 * Its pages set no cookie, reach no other origin and run no script. A fictitious practitioner of
 * the fixtures that no other spec uses; the sites are on on the second server only, and absent
 * from the first one.
 */

const PRACTITIONER = {
	rpps: "19999991318",
	slug: "benoit-essaibf-19999991318",
	name: "Benoit Essaibf",
	/** As their pages print it. */
	title: "Dr Benoit Essaibf",
};
const EDITOR = `${PRACTICE_SITES_URL}/fr/pro/site`;
const SLUG = "cabinet-essaibf";
const SITE = practiceSiteOrigin(SLUG);

test.describe.configure({ mode: "serial" });

const sql = testDb();
let context: BrowserContext;
let page: Page;
let practitionerId = 0;
let organizationId = "";

/** The page claimed and published, with its hours, its fees and an agenda open to bookings. */
async function seedOwnedPage(ownerEmail: string) {
	const [row] = await sql<{ id: number; siteId: number }[]>`
		SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
		WHERE p.national_id = ${PRACTITIONER.rpps}
	`;
	if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
	practitionerId = row.id;
	organizationId = randomUUID();
	const morning = [{ start: "09:00", end: "12:30" }];
	const day = [...morning, { start: "14:00", end: "18:30" }];
	await sql.begin(async (tx) => {
		await tx`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, ${PRACTITIONER.name}, ${`site-${organizationId}`})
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
			INSERT INTO directory.practitioner_profiles (practitioner_id, headline, bio, languages, fees,
				payment_methods, accessibility, published_at)
			VALUES (${row.id}, 'Médecin de famille', ${"Le cabinet reçoit les adultes et les enfants.\n\nLes visites à domicile sont possibles l’après-midi."},
				'{fr,en}', ${tx.json({ items: [{ label: "Consultation", amount: 30 }] })},
				'{card,cash}', ${tx.json({ stepFree: true, lift: true, parking: null, notes: "Deuxième étage." })}, now())
		`;
		await tx`
			INSERT INTO directory.practitioner_opening_hours (practitioner_id, site_id, hours)
			VALUES (${row.id}, ${row.siteId}, ${tx.json({ "1": day, "2": day, "4": day, "6": morning })})
		`;
		await tx`
			INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
				opened_at, min_notice_min, horizon_days, step_min, manual_validation,
				cancellation_cutoff_min, require_phone, ask_first_visit)
			VALUES (${organizationId}, ${row.id}, ${row.siteId}, 'Europe/Paris', 'open', now(), 60, 60,
				15, false, 1440, true, true)
		`;
		await tx`SELECT directory.refresh_practitioner(${[row.id]}::integer[])`;
	});
}

/** Design review captures (E2E_SCREENSHOTS_DIR), at both widths and themes. Not an assertion. */
async function shoot(target: Page, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	for (const [label, width, height] of [
		["desktop", 1280, 900],
		["mobile", 390, 844],
	] as const) {
		await target.setViewportSize({ width, height });
		for (const colorScheme of ["light", "dark"] as const) {
			await target.emulateMedia({ colorScheme });
			await target.waitForTimeout(300);
			await target.screenshot({
				path: join(dir, `${name}-${label}-${colorScheme}.png`),
				fullPage: true,
			});
		}
	}
	await target.emulateMedia({ colorScheme: null });
}

/** axe in both themes on a phone, where nothing may scroll sideways, then on a desktop. */
async function checkBothWidths(target: Page) {
	for (const [width, height] of [
		[390, 844],
		[1280, 900],
	] as const) {
		await target.setViewportSize({ width, height });
		expect(await target.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
			width,
		);
		expect(await axeViolations(target)).toEqual([]);
	}
}

/** A visitor who never came: what their browser asks for, and what it is asked to keep. */
async function visitor(open: (options: { locale: string }) => Promise<BrowserContext>) {
	const own = await open({ locale: "fr-FR" });
	const target = await own.newPage();
	const origins = new Set<string>();
	const scripts: string[] = [];
	const cookies: string[] = [];
	target.on("request", (request) => {
		origins.add(new URL(request.url()).origin);
		if (request.resourceType() === "script") scripts.push(request.url());
	});
	target.on("response", async (response) => {
		const cookie = await response.headerValue("set-cookie").catch(() => null);
		if (cookie) cookies.push(cookie);
	});
	const expectNoTrace = async (origin: string) => {
		await target.waitForLoadState("networkidle");
		expect([...origins]).toEqual([origin]);
		expect(scripts).toEqual([]);
		expect(cookies).toEqual([]);
		expect(await own.cookies()).toEqual([]);
		expect(
			await target.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)].flat()),
		).toEqual([]);
	};
	return { context: own, page: target, expectNoTrace };
}

test.beforeAll(async ({ browser, request }) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTITIONER.rpps);
	context = await browser.newContext({ locale: "fr-FR" });
	page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: PRACTITIONER.name,
		baseURL: PRACTICE_SITES_URL,
	});
	await seedOwnedPage(account.email);
});

test.afterAll(async () => {
	await context?.close();
	await resetPractitioner(PRACTITIONER.rpps);
	await sql.end();
});

test.use({ baseURL: PRACTICE_SITES_URL });

test("the owner prepares a site, previews it and publishes it", async () => {
	test.setTimeout(150_000);
	// A drawn portrait, uploaded as any photo of a page.
	await page.setContent(
		`<svg id="portrait" width="400" height="400"><rect width="400" height="400" fill="#9db8b2"/>
		<circle cx="200" cy="160" r="70" fill="#f2e6d8"/><circle cx="200" cy="400" r="150" fill="#2f5d56"/></svg>`,
	);
	const portrait = await page.locator("#portrait").screenshot();
	await page.goto("/fr/pro/page");
	// Until the page is interactive, nothing listens to the field.
	await expect(async () => {
		await page
			.locator('input[type="file"]')
			.setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: portrait });
		await expect(page.getByRole("img", { name: "Photo actuelle" })).toBeVisible();
	}).toPass();

	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Votre site web" })
		.click();
	await expect(page).toHaveURL(EDITOR);
	await expect(page.getByRole("heading", { level: 1, name: "Votre site web" })).toBeVisible();
	const slug = page.getByRole("textbox", { name: "Adresse du site" });
	await expect(slug).toHaveValue("dr-benoit-essaibf");
	const publish = page.getByRole("button", { name: "Publier le site" });
	await expect(publish).toBeDisabled();
	await expect(publish).toHaveAccessibleDescription("Enregistrez d’abord les réglages.");
	await expect(page.getByRole("link", { name: /Voir l’aperçu/ })).toHaveCount(0);

	// Refused, with the reason on each field, the first of which takes the focus.
	const save = page.getByRole("button", { name: "Enregistrer", exact: true });
	await slug.fill("urgences");
	const siret = page.getByRole("textbox", { name: "SIRET (facultatif)" });
	await siret.fill("00000000100009");
	await save.press("Enter");
	await expect(slug).toBeFocused();
	await expect(slug).toHaveAccessibleDescription(/Cette adresse est réservée/);
	await expect(siret).toHaveAccessibleDescription(/Ce SIRET n’est pas valide/);
	await checkBothWidths(page);
	await shoot(page, "editor-errors");

	await slug.fill(SLUG);
	await expect(slug).toHaveAccessibleDescription(new RegExp(`^${SLUG}\\.sites\\.localhost`));
	await siret.fill("000 000 001 00008");
	await page.getByRole("radio", { name: /Lagon/ }).press("Space");
	await page
		.getByRole("textbox", { name: /Texte d’accueil/ })
		.fill("Bienvenue au cabinet, parents & enfants.");

	// The order changes with the keyboard, the moved section keeping the focus.
	const up = page.getByRole("button", { name: "Monter : Langues parlées" });
	for (const position of [4, 3, 2, 1]) {
		await up.press("Enter");
		await expect(page.getByText(`Langues parlées : position ${position} sur 7`)).toBeAttached();
	}
	await expect(up).toBeDisabled();
	await expect(up).toBeFocused();
	await page.getByRole("checkbox", { name: "Informations pratiques" }).press("Space");

	// Saved without its legal notice: a draft its owner can see, not publish.
	await save.press("Enter");
	await expect(page.getByText("Enregistré. Personne d’autre ne voit votre site")).toBeVisible();
	await expect(publish).toBeDisabled();
	await expect(publish).toHaveAccessibleDescription(/Confirmez les mentions légales/);
	await page.getByRole("checkbox", { name: "Je confirme l’exactitude" }).press("Space");
	await save.press("Enter");
	await expect(publish).toBeEnabled();
	await page.reload();
	await expect(slug).toHaveValue(SLUG);
	await expect(siret).toHaveValue("00000000100008");
	await expectNoAxeViolations(page);

	const opened = context.waitForEvent("page");
	await page.getByRole("link", { name: /Voir l’aperçu/ }).click();
	const preview = await opened;
	await expect(preview.getByText("personne d’autre que vous ne voit cette page")).toBeVisible();
	await expect(preview.getByRole("heading", { level: 1 })).toHaveText(PRACTITIONER.title);
	await expect
		.poll(() => preview.getByRole("img").evaluate((image: HTMLImageElement) => image.naturalWidth))
		.toBeGreaterThan(0);
	await checkBothWidths(preview);
	await shoot(preview, "preview");
	await preview.getByRole("link", { name: "Mentions légales" }).click();
	await expect(preview.getByRole("heading", { level: 1 })).toHaveText("Mentions légales");
	await preview.close();

	// A draft is nobody's to find.
	expect((await page.request.get(`/site/${SLUG}`)).status()).toBe(404);
	await publish.click();
	await expect(page.getByText("Votre site est en ligne.", { exact: true })).toBeVisible();
	await expect(page.getByRole("link", { name: new RegExp(SLUG) })).toHaveAttribute(
		"href",
		`${SITE}/`,
	);
	await checkBothWidths(page);
	await shoot(page, "editor");
});

test("a visitor reads it on its own host, without a cookie, a script or a third party", async ({
	browser,
}) => {
	test.setTimeout(150_000);
	const visit = await visitor((options) => browser.newContext(options));
	const site = visit.page;
	const response = await site.goto(`${SITE}/`);
	expect(response?.status()).toBe(200);
	expect(response?.headers()["x-robots-tag"]).toBeUndefined();
	await expect(site).toHaveTitle(`${PRACTITIONER.title}, Médecin généraliste`);
	await expect(site.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE}/`);
	await expect(site.getByRole("heading", { level: 2 })).toHaveText([
		"Langues parlées",
		"Présentation",
		"Qui vous reçoit",
		"Horaires",
		"Honoraires et Assurance Maladie",
		"Adresse et accès",
	]);
	await expect(site.getByText("Bienvenue au cabinet, parents & enfants.")).toBeVisible();
	await expect(site.getByRole("row", { name: /^Lundi 09:00–12:30 ?14:00–18:30$/ })).toBeVisible();
	await expect(site.getByText("30 €")).toBeVisible();
	await expect(site.getByRole("link", { name: "Prendre rendez-vous en ligne" })).toHaveAttribute(
		"href",
		new RegExp(`^${PRACTICE_SITES_URL}/fr/praticien/${PRACTITIONER.slug}`),
	);
	const data = JSON.parse(
		(await site.locator('script[type="application/ld+json"]').textContent()) ?? "",
	);
	expect(JSON.stringify(data)).toContain(PRACTITIONER.name);

	// The keyboard reaches the content first.
	await site.keyboard.press("Tab");
	await expect(site.getByRole("link", { name: "Aller au contenu" })).toBeFocused();
	for (const theme of PRACTICE_SITE_THEMES) {
		await sql`UPDATE directory.practice_sites SET theme = ${theme}
			WHERE practitioner_id = ${practitionerId}`;
		await site.reload();
		await checkBothWidths(site);
		await shoot(site, `site-${theme}`);
	}
	await site.getByRole("link", { name: "Mentions légales" }).click();
	await expect(site).toHaveURL(`${SITE}/mentions-legales`);
	await expect(site.getByText("000 000 001 00008")).toBeVisible();
	await checkBothWidths(site);
	await shoot(site, "legal");
	await site.getByRole("link", { name: "Retour à l’accueil" }).click();
	await expect(site).toHaveURL(`${SITE}/`);
	await visit.expectNoTrace(SITE);

	// Nothing else of the app answers on that host, nor any site on an unknown one.
	const status = async (url: string) => {
		const answer = await site.goto(url);
		return answer?.status();
	};
	expect(await status(`${SITE}/robots.txt`)).toBe(200);
	for (const path of ["/fr", "/fr/pro/connexion", "/api/health", "/api/auth/get-session"]) {
		expect(await status(`${SITE}${path}`), path).toBe(404);
	}
	await checkBothWidths(site);
	expect(await status(`${practiceSiteOrigin("un-autre-cabinet")}/`)).toBe(404);

	// By path, on the app's own host: the same site, which search engines leave alone.
	const byPath = await site.goto(`${PRACTICE_SITES_URL}/site/${SLUG}`);
	expect(byPath?.status()).toBe(200);
	expect(byPath?.headers()["x-robots-tag"]).toBe("noindex");
	await expect(site.locator('link[rel="canonical"]')).toHaveCount(0);
	await expect(site.getByRole("heading", { level: 1 })).toHaveText(PRACTITIONER.title);
	expect(await visit.context.cookies()).toEqual([]);
	await visit.context.close();
});

test("the downloaded site works on any web server", async ({ browser }) => {
	test.setTimeout(90_000);
	const dir = mkdtempSync(join(tmpdir(), "practice-site-"));
	const server = createServer((request, response) => {
		const name = (request.url ?? "/").slice(1) || "index.html";
		if (!readdirSync(dir).includes(name)) return response.writeHead(404).end();
		const type = { html: "text/html", css: "text/css", webp: "image/webp", woff2: "font/woff2" };
		response
			.writeHead(200, {
				"content-type": type[name.split(".").at(-1) as keyof typeof type] ?? "text/plain",
			})
			.end(readFileSync(join(dir, name)));
	});
	try {
		await page.goto(EDITOR);
		const downloading = page.waitForEvent("download");
		await page.getByRole("button", { name: "Télécharger le site (.zip)" }).click();
		const download = await downloading;
		expect(download.suggestedFilename()).toBe(`site-${SLUG}.zip`);
		await expect(page.getByText("Votre site est téléchargé.")).toBeVisible();
		// Opened by a real unzip, which checks every file's checksum.
		execFileSync("unzip", ["-q", await download.path(), "-d", dir]);

		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		const visit = await visitor((options) => browser.newContext(options));
		await visit.page.goto(origin);
		await expect(visit.page.getByRole("heading", { level: 1 })).toHaveText(PRACTITIONER.title);
		await expect(visit.page.locator("script")).toHaveCount(0);
		expect(
			await visit.page.evaluate(async () => {
				await document.fonts.ready;
				const image = document.querySelector("img");
				return [document.fonts.check("16px Allo"), (image?.naturalWidth ?? 0) > 0];
			}),
		).toEqual([true, true]);
		await checkBothWidths(visit.page);
		await visit.page.getByRole("link", { name: "Mentions légales" }).click();
		await expect(visit.page).toHaveURL(`${origin}/mentions-legales.html`);
		await expect(visit.page.getByText(/À compléter/)).toBeVisible();
		await shoot(visit.page, "export-legal");
		await visit.page.getByRole("link", { name: "Retour à l’accueil" }).click();
		await visit.expectNoTrace(origin);
		await visit.context.close();
	} finally {
		server.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the owner takes it down, and it is gone at once", async () => {
	await page.goto(EDITOR);
	await page.getByRole("button", { name: "Retirer le site" }).click();
	await expect(page.getByText("Votre site n’est plus en ligne.")).toBeVisible();
	await expect(page.getByRole("button", { name: "Publier le site" })).toBeEnabled();
	expect((await page.request.get(`/site/${SLUG}`)).status()).toBe(404);
	expect((await page.request.get(`/site/${SLUG}/photo.webp`)).status()).toBe(404);
});

test("nothing of it exists where the feature is off", async () => {
	const off = `http://localhost:${process.env.E2E_PORT ?? 3100}`;
	await sql`UPDATE directory.practice_sites SET published_at = now()
		WHERE practitioner_id = ${practitionerId}`;
	expect((await page.request.get(`/site/${SLUG}`)).status()).toBe(200);

	// Signed in on both servers: cookies ignore the port.
	await page.goto(`${off}/fr/pro/tableau-de-bord`);
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.getByRole("link", { name: "Votre site web" })).toHaveCount(0);
	for (const path of [
		"/fr/pro/site",
		"/fr-en/pro/site",
		`/site/${SLUG}`,
		`/site/${SLUG}/style.css`,
		`/api/pro/site/${organizationId}/preview`,
		`/api/pro/site/${organizationId}/export`,
	]) {
		expect((await page.request.get(`${off}${path}`)).status(), path).toBe(404);
	}
	// Nor in a market without sites, where the feature is on.
	expect((await page.request.get("/ie/pro/site")).status()).toBe(404);
});

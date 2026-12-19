import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { axeViolations } from "./axe";
import { E2E_BOOKING_ENV } from "./booking-env";
import { firstFreeCell, ownClientAddress, panel } from "./booking-helpers";
import { createProAccount, expectNoAxeViolations, resetPractitioner, testDb } from "./pro";

/*
 * Opening hours and absences, from the owner's editor to the public pages: what is entered at
 * `/pro/horaires` shows on the page, its structured data, the search and the listing; the days of
 * an absence leave online booking and come back when it is deleted; the scheduled job puts an
 * absence on the page, and takes it off, on its day. A fictitious practitioner of the fixtures
 * that no other spec uses, with an agenda open every day.
 */

const PRACTITIONER = { rpps: "19999991268", slug: "gaelle-essaiba-19999991268" };
const PUBLIC = `/fr/praticien/${PRACTITIONER.slug}`;
const LISTING = "/fr/medecin-generaliste/75-paris/paris-7e-arrondissement";

test.describe.configure({ mode: "serial" });

const sql = testDb();
let context: BrowserContext;
let page: Page;
let practitionerId = 0;

/** A civil day in Paris, `offset` days from today: as a field takes it, and as a page writes it. */
function day(offset: number) {
	const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(
		Date.now() + offset * 86_400_000,
	);
	const noon = new Date(`${iso}T12:00:00Z`);
	const written = (options: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...options })
			.format(noon)
			.replace(/^1 /, "1er ");
	return {
		iso,
		full: written({ day: "numeric", month: "long", year: "numeric" }),
		short: written({ day: "numeric", month: "long" }),
	};
}

/** "Absence du 2 août au 20 août 2027", with both years when they differ. */
function period(from: ReturnType<typeof day>, until: ReturnType<typeof day>) {
	const sameYear = from.iso.slice(0, 4) === until.iso.slice(0, 4);
	return `Absence du ${sameYear ? from.short : from.full} au ${until.full}`;
}

/** The page claimed, published, and its agenda open every day from 08:00 to 19:00. */
async function seedOwnedPage(ownerEmail: string) {
	const [row] = await sql<{ id: number; siteId: number }[]>`
		SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
		JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
		WHERE p.national_id = ${PRACTITIONER.rpps}
	`;
	if (!row) throw new Error("Import packages/etl/fixtures/fr first.");
	practitionerId = row.id;
	const organizationId = randomUUID();
	await sql.begin(async (tx) => {
		await tx`
			INSERT INTO directory.organization (id, name, slug)
			VALUES (${organizationId}, 'Gaelle Essaiba', ${`schedule-${organizationId}`})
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
			INSERT INTO directory.practitioner_profiles (practitioner_id, fees, payment_methods, published_at)
			VALUES (${row.id}, ${tx.json({ items: [{ label: "Consultation", amount: 30 }] })},
				'{card}', now())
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

/** The scheduled jobs, against this server, as the host's scheduler runs them. */
function runJob(name: string) {
	execFileSync("bun", ["run", "jobs:tick", name], {
		cwd: fileURLToPath(new URL("..", import.meta.url)),
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			APP_URL: `http://localhost:${process.env.E2E_PORT ?? 3100}`,
			SKIP_ENV_VALIDATION: "1",
		},
		stdio: "pipe",
	});
}

/** The page as a new visitor is served it. */
async function publicHtml() {
	const response = await page.request.get(PUBLIC);
	expect(response.status()).toBe(200);
	return response.text();
}

/** The `openingHoursSpecification` of the practice in the page's structured data. */
async function hoursInJsonLd(): Promise<Record<string, unknown>[]> {
	const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
	const nodes = scripts.flatMap((text) => {
		const data = JSON.parse(text) as { "@graph"?: Record<string, unknown>[] };
		return data["@graph"] ?? [data as Record<string, unknown>];
	});
	const practice = nodes.find((node) => node.openingHoursSpecification);
	return (practice?.openingHoursSpecification ?? []) as Record<string, unknown>[];
}

/** A day's field takes a date typed in the field's own format and leaves it on blur. */
async function typeDate(field: Locator, iso: string) {
	const [year, month, date] = iso.split("-");
	await field.fill(
		(await field.getAttribute("type")) === "date" ? iso : `${date}/${month}/${year}`,
	);
	await field.press("Tab");
}

/** Design review captures (E2E_SCREENSHOTS_DIR), at both widths. Not an assertion. */
async function shoot(name: string, fullPage = true) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	const size = page.viewportSize();
	for (const [label, width, height] of [
		["desktop", 1440, 900],
		["mobile", 390, 844],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(400);
		await page.screenshot({ path: join(dir, `${name}-${label}.png`), fullPage });
	}
	if (size) await page.setViewportSize(size);
}

/** axe in both themes on a phone, where nothing may scroll sideways, then on a desktop. */
async function checkBothWidths() {
	const size = page.viewportSize();
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	expect(await axeViolations(page)).toEqual([]);
	if (size) await page.setViewportSize(size);
	expect(await axeViolations(page)).toEqual([]);
}

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	await resetPractitioner(PRACTITIONER.rpps);
	context = await browser.newContext({ locale: "fr-FR" });
	page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: "Gaelle Essaiba",
		baseURL: baseURL as string,
	});
	await seedOwnedPage(account.email);
	// The claim was written behind the server's back: the job expires the page it cached.
	runJob("next-free");
});

test.afterAll(async () => {
	await context?.close();
	await resetPractitioner(PRACTITIONER.rpps);
	await sql.end();
});

test("the owner enters the week of a place, with the keyboard, and the page shows it", async () => {
	test.setTimeout(120_000);
	await page.goto("/fr/pro/page");
	await page
		.getByRole("navigation", { name: "Espace praticien" })
		.getByRole("link", { name: "Horaires et absences" })
		.click();
	await expect(page).toHaveURL(/\/fr\/pro\/horaires$/);
	await expect(page.getByRole("heading", { level: 1, name: "Horaires et absences" })).toBeVisible();
	await expect(page.getByText("Aucune absence prévue.")).toBeVisible();

	// Monday morning, then an afternoon, then the same on the other working days.
	await page.getByRole("button", { name: "Ajouter des horaires, Lundi" }).press("Enter");
	await expect(page.getByLabel("Lundi, ouverture")).toHaveValue("09:00");
	await page.getByRole("button", { name: "Ajouter des horaires, Lundi" }).press("Enter");
	const closes = page.getByLabel("Lundi 2, fermeture");
	await closes.fill("13:00");
	await closes.press("Tab");

	// Refused, with the reason on the field, which takes the focus.
	const save = page.getByRole("button", { name: "Enregistrer les horaires" });
	await save.press("Enter");
	await expect(closes).toBeFocused();
	await expect(closes).toHaveAccessibleDescription(
		/Chaque heure de fermeture doit suivre son heure d’ouverture\./,
	);
	await checkBothWidths();
	await shoot("editor-error");
	await closes.fill("18:30");
	await closes.press("Tab");

	const copy = page.getByRole("button", { name: "Copier vers d’autres jours, Lundi" });
	await copy.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Copier ces horaires vers" });
	await expect(dialog.getByRole("checkbox", { name: "Vendredi" })).toBeChecked();
	await expect(dialog.getByRole("checkbox", { name: "Samedi" })).not.toBeChecked();
	expect(await axeViolations(page)).toEqual([]);
	await shoot("editor-copy", false);
	await dialog.getByRole("checkbox", { name: "Mercredi" }).press("Space");
	await dialog.getByRole("button", { name: "Copier" }).press("Enter");
	await expect(dialog).toBeHidden();
	await expect(copy).toBeFocused();
	await expect(page.getByLabel("Vendredi 2, fermeture")).toHaveValue("18:30");
	await expect(page.getByLabel("Mercredi, ouverture")).toHaveCount(0);

	await page.getByRole("checkbox", { name: "Sur rendez-vous uniquement" }).press("Space");
	await page
		.getByLabel("Note pour les patients (facultatif)")
		.fill("Deuxième étage, sonner deux fois.");
	await save.press("Enter");
	await expect(page.getByText("Enregistré. Votre page publique est à jour.")).toBeVisible();
	await page.reload();
	await expect(page.getByLabel("Vendredi 2, fermeture")).toHaveValue("18:30");
	await expectNoAxeViolations(page);

	await page.goto(PUBLIC);
	const places = page.getByRole("main");
	// The usual week, apart from the days by date under it.
	const week = places.getByRole("list").filter({ has: page.getByText("Lundi", { exact: true }) });
	await expect(week.getByText("09:00–12:00")).toHaveCount(4);
	await expect(week.getByText("14:00–18:30")).toHaveCount(4);
	await expect(places.getByText("Prochains jours")).toBeVisible();
	await expect(places.getByText("Sur rendez-vous uniquement")).toBeVisible();
	await expect(places.getByText("Deuxième étage, sonner deux fois.")).toBeVisible();
	await expect(places.getByText(/^Non renseigné :.*Horaires/)).toHaveCount(0);
	// The week; a public holiday in the next 14 days adds a dated closure after it.
	expect((await hoursInJsonLd()).filter((spec) => !spec.validFrom)).toEqual([
		{
			"@type": "OpeningHoursSpecification",
			dayOfWeek: ["Monday", "Tuesday", "Thursday", "Friday"].map(
				(name) => `https://schema.org/${name}`,
			),
			opens: "09:00",
			closes: "12:00",
		},
		{
			"@type": "OpeningHoursSpecification",
			dayOfWeek: ["Monday", "Tuesday", "Thursday", "Friday"].map(
				(name) => `https://schema.org/${name}`,
			),
			opens: "14:00",
			closes: "18:30",
		},
	]);
});

test("special hours on a day show by date on the page, and a closed one leaves booking", async () => {
	test.setTimeout(150_000);
	const closed = day(2);
	const special = day(3);
	// The free times offered on a day, in the booking panel's first week.
	const firstSlotOn = async (date: ReturnType<typeof day>) => {
		await page.goto(`${PUBLIC}?rdv=1`);
		await expect(firstFreeCell(panel(page))).toBeVisible();
		return (
			panel(page)
				// The grid writes the first of a month without the ordinal.
				.locator(
					`[role="gridcell"][aria-label*=" ${date.short.replace(/^1er /, "1 ")}"]:not([aria-disabled])`,
				)
				.count()
		);
	};
	expect(await firstSlotOn(closed)).toBeGreaterThan(0);

	await page.goto("/fr/pro/horaires");
	await expect(page.getByText("Aucun horaire exceptionnel prévu.")).toBeVisible();
	const add = page.getByRole("button", { name: "Ajouter des horaires exceptionnels" });
	await add.press("Enter");
	let dialog = page.getByRole("dialog", { name: "Ajouter des horaires exceptionnels" });
	await typeDate(dialog.getByLabel("Jour", { exact: true }), closed.iso);
	await dialog.getByRole("checkbox", { name: "Fermé toute la journée" }).press("Space");
	await dialog.getByLabel("Note pour les patients (facultatif)").fill("Inventaire.");
	await checkBothWidths();
	await dialog
		.getByRole("button", { name: "Enregistrer les horaires exceptionnels" })
		.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.getByText("Horaires exceptionnels enregistrés.")).toBeVisible();

	// Another day: special hours without an appointment.
	await add.click();
	dialog = page.getByRole("dialog", { name: "Ajouter des horaires exceptionnels" });
	await typeDate(dialog.getByLabel("Jour", { exact: true }), special.iso);
	await dialog.getByRole("combobox", { name: "Horaires, type" }).click();
	await page.getByRole("option", { name: "Sans RDV", exact: true }).click();
	await dialog.getByRole("button", { name: "Enregistrer les horaires exceptionnels" }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole("listitem").filter({ hasText: special.full })).toContainText(
		"09:00–12:00 (Sans RDV)",
	);
	await expectNoAxeViolations(page);
	await shoot("editor-special-hours");

	await page.goto(PUBLIC);
	const upcoming = page
		.getByRole("main")
		.getByRole("definition")
		.filter({ has: page.getByText("Fermeture exceptionnelle") });
	await expect(upcoming.first()).toContainText("Inventaire.");
	await expect(page.getByText("Horaires exceptionnels").first()).toBeVisible();
	await expect(page.getByText("· Sans RDV").first()).toBeVisible();
	// Every range then says what it is for, the week's included.
	await expect(page.getByText("· Sur RDV au cabinet").first()).toBeVisible();
	// The second week behind a disclosure that works without a script.
	await page.getByText("La semaine suivante").click();
	await checkBothWidths();
	await shoot("public-next-days");
	const dated = (await hoursInJsonLd()).filter((spec) => spec.validFrom);
	expect(dated).toContainEqual({
		"@type": "OpeningHoursSpecification",
		opens: "00:00",
		closes: "00:00",
		validFrom: closed.iso,
		validThrough: closed.iso,
	});
	expect(dated).toContainEqual({
		"@type": "OpeningHoursSpecification",
		opens: "09:00",
		closes: "12:00",
		validFrom: special.iso,
		validThrough: special.iso,
	});
	expect(await firstSlotOn(closed)).toBe(0);

	// Taken off: the day is back to the week, and to booking.
	await page.goto("/fr/pro/horaires");
	for (const date of [closed, special]) {
		await page.getByRole("button", { name: `Supprimer, ${date.full}` }).click();
		await expect(page.getByText("Horaires exceptionnels supprimés.")).toBeVisible();
	}
	await expect(page.getByText("Aucun horaire exceptionnel prévu.")).toBeVisible();
	expect(await firstSlotOn(closed)).toBeGreaterThan(0);
});

test("an absence shows on the public pages and closes its days to booking until it is deleted", async () => {
	test.setTimeout(150_000);
	const from = day(0);
	const until = day(4);
	const back = day(5);

	// Cached before the absence, as every visitor has seen them.
	const listed = page.getByRole("listitem").filter({ hasText: "Essaiba" });
	for (const url of ["/fr/recherche?quoi=Gaelle+Essaiba", LISTING]) {
		await page.goto(url);
		await expect(listed.first()).toBeVisible();
		await expect(page.getByText(/Absence jusqu’au/)).toHaveCount(0);
	}
	const firstSlot = async () => {
		await page.goto(`${PUBLIC}?rdv=1`);
		const cell = firstFreeCell(panel(page));
		await expect(cell).toBeVisible();
		return (await cell.getAttribute("aria-label")) ?? "";
	};
	const before = await firstSlot();
	expect(before).not.toContain(back.short);

	await page.goto("/fr/pro/horaires");
	const add = page.getByRole("button", { name: "Ajouter une absence" });
	await add.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Ajouter une absence" });
	await expect(dialog).toBeVisible();
	await expect(
		dialog.getByRole("checkbox", { name: "Ne proposer aucun rendez-vous en ligne ces jours-là" }),
	).toBeChecked();
	await checkBothWidths();
	// One place: which one is not a question.
	await expect(dialog.getByLabel("Lieu")).toHaveCount(0);
	const last = dialog.getByLabel("Dernier jour d’absence");
	await typeDate(last, until.iso);
	await dialog.getByLabel("Note pour les patients (facultatif)").fill("Congés.");
	await shoot("editor-absence", false);
	await dialog.getByRole("button", { name: "Enregistrer l’absence" }).press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.getByText("Absence enregistrée.")).toBeVisible();
	await expect(add).toBeFocused();
	const row = page.getByRole("listitem").filter({ hasText: period(from, until) });
	await expect(row).toContainText("En cours");
	await expectNoAxeViolations(page);
	await shoot("editor");

	await page.goto(PUBLIC);
	await expect(page.getByText(period(from, until))).toBeVisible();
	await expect(page.getByText("Congés.")).toBeVisible();
	await expect(page.getByText(/En cas d’urgence vitale, appelez le 15/)).toBeVisible();
	await checkBothWidths();
	await shoot("public");
	expect(await hoursInJsonLd()).toContainEqual({
		"@type": "OpeningHoursSpecification",
		opens: "00:00",
		closes: "00:00",
		validFrom: from.iso,
		validThrough: until.iso,
	});
	for (const [url, name] of [
		["/fr/recherche?quoi=Gaelle+Essaiba", "search"],
		[LISTING, "listing"],
	] as const) {
		await page.goto(url);
		await expect(listed.first()).toContainText(`Absence jusqu’au ${until.full}`);
		expect(await axeViolations(page)).toEqual([]);
		await shoot(name, false);
	}
	// The first time offered is the day after the last one.
	expect(await firstSlot()).toContain(back.short);

	await page.goto("/fr/pro/horaires");
	await page.getByRole("button", { name: /^Supprimer, Absence du / }).press("Enter");
	await expect(page.getByText("Absence supprimée.")).toBeVisible();
	await expect(add).toBeFocused();
	await expect(page.getByText("Aucune absence prévue.")).toBeVisible();
	const after = await firstSlot();
	expect(after).not.toContain(back.short);
	await expect(page.getByText(period(from, until))).toHaveCount(0);
});

test("an absence goes on the page, and leaves it, on its day, by the scheduled job alone", async () => {
	test.setTimeout(120_000);
	// Entered well ahead: the page says nothing of it yet.
	const planned = { from: day(40), until: day(45) };
	await page.goto("/fr/pro/horaires");
	await page.getByRole("button", { name: "Ajouter une absence" }).click();
	const dialog = page.getByRole("dialog", { name: "Ajouter une absence" });
	await typeDate(dialog.getByLabel("Premier jour d’absence"), planned.from.iso);
	await typeDate(dialog.getByLabel("Dernier jour d’absence"), planned.until.iso);
	await dialog.getByRole("button", { name: "Enregistrer l’absence" }).click();
	await expect(page.getByText(`Affichée sur votre page à partir du ${day(10).full}`)).toBeVisible();
	await expect(page.getByText("Aucune absence prévue.")).toHaveCount(0);
	expect(await publicHtml()).not.toContain("Absence du");
	await page.goto(LISTING);

	// Days pass: moving its dates back is moving the clock on. The page is still the cached one.
	const move = (from: string, until: string) => sql`
		UPDATE directory.practitioner_absences SET starts_on = ${from}, ends_on = ${until}
		WHERE practitioner_id = ${practitionerId} AND displayed_phase <> 'ended'
	`;
	await move(day(-1).iso, day(3).iso);
	expect(await publicHtml()).not.toContain("Absence du");
	runJob("absences");
	expect(await publicHtml()).toContain(period(day(-1), day(3)));
	await page.goto(LISTING);
	const away = page.getByText(`Absence jusqu’au ${day(3).full}`);
	await expect(away).toBeVisible();

	await move(day(-6).iso, day(-1).iso);
	expect(await publicHtml()).toContain("Absence du");
	runJob("absences");
	expect(await publicHtml()).not.toContain("Absence du");
	await page.goto(LISTING);
	await expect(page.getByText(/Absence jusqu’au/)).toHaveCount(0);
});

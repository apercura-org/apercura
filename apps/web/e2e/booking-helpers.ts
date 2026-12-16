import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type APIRequestContext, expect, type Locator, type Page } from "@playwright/test";
import { waitForEmail } from "./mailpit";

let counter = 0;

/** A fictitious patient with a unique address (the per-email hold limit is 3 an hour). */
export function patient(label: string) {
	counter += 1;
	const id = `${Date.now().toString(36)}${counter}${Math.random().toString(36).slice(2, 6)}`;
	return {
		firstName: "Alexis",
		lastName: "Fictif",
		email: `e2e-${label}-${id}@example.test`,
		phone: "06 12 34 56 78",
	};
}

/**
 * A distinct client address per test (the server trusts one proxy hop in e2e), so the
 * per-IP booking limits of one test never block another.
 */
export async function ownClientAddress(page: Page) {
	counter += 1;
	const octets = [10, (Date.now() >> 8) & 255, Date.now() & 255, (counter * 37) & 255];
	await page.setExtraHTTPHeaders({ "x-forwarded-for": octets.join(".") });
}

/**
 * Saves a screenshot under E2E_SCREENSHOTS_DIR (design review), when set. The step is shown from
 * its top: the booking sheet (or the page) scrolls back up, or `anchor` scrolls to the top.
 */
export async function capture(page: Page, name: string, anchor?: Locator) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) {
		return;
	}
	mkdirSync(dir, { recursive: true });
	if (anchor) {
		await anchor.evaluate((element) => element.scrollIntoView({ block: "start" }));
	} else {
		await page.evaluate(() => {
			const body = document.querySelector("[data-sheet-body]");
			if (body) {
				body.scrollTo({ top: 0 });
			} else {
				window.scrollTo({ top: 0 });
			}
		});
	}
	// Show each slot grid from its first column (clicks scroll it sideways), then bring the
	// stamped time into view when it lies further right.
	await page.evaluate(() => {
		for (const grid of document.querySelectorAll('[role="grid"]')) {
			if (grid.parentElement) {
				grid.parentElement.scrollLeft = 0;
			}
		}
		document
			.querySelector('[role="gridcell"][aria-selected="true"]')
			?.scrollIntoView({ block: "nearest", inline: "nearest" });
	});
	// Let the stamp animation and focus rings settle.
	await page.waitForTimeout(400);
	await page.screenshot({ path: join(dir, `${name}.png`), fullPage: false });
}

export function panel(page: Page) {
	return page.getByRole("dialog", { name: "Prendre rendez-vous" });
}

export async function openPanel(page: Page, slug: string) {
	await page.goto(`/praticien/${slug}`);
	await page.getByRole("link", { name: "Prendre rendez-vous" }).click();
	await expect(panel(page)).toBeVisible();
	await expect(page).toHaveURL(/[?&]rdv=1/);
}

/** The first time that can be stamped in the grid; returns its spoken label. */
export async function pickFirstSlot(
	page: Page,
	scope: Page | Locator = panel(page),
): Promise<string> {
	const cell = firstFreeCell(scope);
	await expect(cell).toBeVisible();
	const label = (await cell.getAttribute("aria-label")) ?? "";
	await cell.click();
	await expect(cell).toHaveAttribute("aria-selected", "true");
	return label;
}

/** Bookable cells carry a label and no `aria-disabled`; empty-day cells have no label. */
export function firstFreeCell(scope: Page | Locator): Locator {
	return scope.locator('[role="gridcell"][aria-label]:not([aria-disabled])').first();
}

export async function fillDetails(page: Page, who: ReturnType<typeof patient>) {
	const dialog = panel(page);
	await dialog.getByLabel("Prénom").fill(who.firstName);
	await dialog.getByLabel("Nom", { exact: true }).fill(who.lastName);
	await dialog.getByLabel("Adresse e-mail").fill(who.email);
	await dialog.getByLabel("Téléphone mobile ou fixe").fill(who.phone);
	await dialog.getByText("Oui, c’est la première fois").click();
}

/** The 6-digit code of the latest code email to `email`. */
export async function readCode(request: APIRequestContext, email: string) {
	const mail = await waitForEmail(request, email, /code/i);
	const code = mail.subject.match(/(\d{6})/)?.[1];
	if (!code) {
		throw new Error(`No code in "${mail.subject}"`);
	}
	return code;
}

/** Reason (when asked) → first free time → details → code → confirmation. */
export async function bookThroughPanel(
	page: Page,
	options: {
		slug: string;
		who: ReturnType<typeof patient>;
		reason?: string;
		/** The first free time is in the second fortnight. */
		nextFortnight?: boolean;
	},
) {
	await openPanel(page, options.slug);
	const dialog = panel(page);
	if (options.reason) {
		await dialog.getByText(options.reason, { exact: true }).click();
		await dialog.getByRole("button", { name: "Continuer" }).click();
	}
	if (options.nextFortnight) {
		await dialog.getByRole("button", { name: "14 jours suivants" }).first().click();
	}
	const slot = await pickFirstSlot(page);
	await dialog.getByRole("button", { name: "Continuer" }).click();
	await fillDetails(page, options.who);
	await dialog.getByRole("button", { name: "Recevoir mon code" }).click();
	await expect(dialog.getByRole("heading", { name: "Saisissez votre code" })).toBeVisible({
		timeout: 20_000,
	});
	const code = await readCode(page.request, options.who.email);
	await dialog.getByLabel("Code à 6 chiffres").fill(code);
	await dialog.getByRole("button", { name: "Confirmer le rendez-vous" }).click();
	return { slot };
}

/** The manage link (`/rdv#t=…`) of the confirmation email, made relative to the test server. */
export async function manageLink(request: APIRequestContext, email: string) {
	const mail = await waitForEmail(request, email, /confirmé|demande/i);
	const url = mail.text.match(/https?:\/\/\S+\/rdv#t=[A-Za-z0-9_-]{43}/)?.[0];
	if (!url) {
		throw new Error("No manage link in the confirmation email");
	}
	const parsed = new URL(url);
	return { path: `${parsed.pathname}${parsed.hash}`, token: parsed.hash.slice(3) };
}

/** Presses Tab until `target` has the focus (keyboard-only journeys). */
export async function tabTo(page: Page, target: Locator, max = 60) {
	await target.waitFor();
	for (let index = 0; index < max; index += 1) {
		if (await target.evaluate((element) => element === document.activeElement)) {
			return;
		}
		await page.keyboard.press("Tab");
	}
	throw new Error("Could not reach the element with Tab");
}

/** The seeded practices' time zone: their days and hours are Paris days and hours. */
const PRACTICE_TIME_ZONE = "Europe/Paris";

/** The practice's calendar day (`YYYY-MM-DD`) at `at`. */
export function practiceDay(at: Date): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone: PRACTICE_TIME_ZONE }).format(at);
}

/** `day` (`YYYY-MM-DD`) moved by `days` calendar days. */
export function addDays(day: string, days: number): string {
	const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
	return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** The instant of `hour:minute` on `day` (`YYYY-MM-DD`) in the practice's time zone. */
export function practiceTime(day: string, hour: number, minute = 0): Date {
	const pad = (value: number) => String(value).padStart(2, "0");
	const guess = Date.parse(`${day}T${pad(hour)}:${pad(minute)}:00Z`);
	// The wall time the guess shows in the practice's zone, read back as UTC: the gap is the
	// zone's offset (UTC+1 or UTC+2 in Paris).
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-GB", {
			timeZone: PRACTICE_TIME_ZONE,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
		})
			.formatToParts(guess)
			.map((part) => [part.type, Number(part.value)]),
	);
	const part = (type: string) => parts[type] ?? 0;
	const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
	return new Date(guess - (wall - guess));
}

/** A day as the French pages print it in labels, e.g. "jeudi 26 novembre". */
export function frenchDayLabel(day: string): string {
	return new Intl.DateTimeFormat("fr-FR", {
		weekday: "long",
		day: "numeric",
		month: "long",
		timeZone: PRACTICE_TIME_ZONE,
	}).format(practiceTime(day, 12));
}

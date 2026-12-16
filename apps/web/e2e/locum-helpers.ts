import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	type APIRequestContext,
	type Browser,
	type BrowserContext,
	expect,
	type Page,
} from "@playwright/test";
import { ownClientAddress } from "./booking-helpers";
import { createProAccount, expectNoAxeViolations, type ProAccount, testDb } from "./pro";

/** One side of a replacement: an account signed in, in a browser of its own. */
export type Person = { context: BrowserContext; page: Page; account: ProAccount };

export function pageOf(person: Person | undefined) {
	if (!person) throw new Error("The accounts are set up by the first tests");
	return person.page;
}

export async function openAccount(
	browser: Browser,
	request: APIRequestContext,
	options: { name: string; baseURL: string | undefined },
): Promise<Person> {
	if (!options.baseURL) throw new Error("The specs run against a server of the configuration");
	const context = await browser.newContext();
	const page = await context.newPage();
	await ownClientAddress(page);
	const account = await createProAccount(page, request, {
		name: options.name,
		baseURL: options.baseURL,
	});
	return { context, page, account };
}

/** The page on screen: the router keeps the ones just left, hidden, with their text. */
export const main = (page: Page) => page.getByRole("main");

/** The practitioner's page claimed and verified by the account, as with Pro Santé Connect. */
export async function claimPage(person: { rpps: string; name: string }, email: string) {
	const sql = testDb();
	try {
		const organizationId = randomUUID();
		await sql.begin(async (tx) => {
			const [practitioner] = await tx<{ id: number }[]>`
				SELECT id FROM directory.practitioners WHERE national_id = ${person.rpps}
			`;
			const [account] = await tx<{ id: string }[]>`
				SELECT id FROM directory."user" WHERE email = ${email}
			`;
			if (!practitioner || !account) throw new Error("Seed: practitioner or account missing");
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organizationId}, ${person.name}, ${`locum-${organizationId}`})
			`;
			await tx`
				INSERT INTO directory.member (id, organization_id, user_id, role)
				VALUES (${randomUUID()}, ${organizationId}, ${account.id}, 'owner')
			`;
			await tx`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status, verified_at, decided_at)
				VALUES (${randomUUID()}, ${practitioner.id}, ${account.id}, 'verified', now(), now())
			`;
			await tx`
				UPDATE directory.practitioners
				SET claim_status = 'claimed', owner_org_id = ${organizationId}
				WHERE id = ${practitioner.id}
			`;
		});
	} finally {
		await sql.end();
	}
}

/** Design review captures (E2E_SCREENSHOTS_DIR), at 390 and 1440 px. Not an assertion. */
async function shoot(page: Page, name: string) {
	const dir = process.env.E2E_SCREENSHOTS_DIR;
	if (!dir) return;
	mkdirSync(dir, { recursive: true });
	for (const [label, width, colorScheme] of [
		["mobile", 390, "light"],
		["desktop", 1440, "light"],
		["desktop-dark", 1440, "dark"],
	] as const) {
		await page.emulateMedia({ colorScheme });
		await page.setViewportSize({ width, height: 900 });
		await page.waitForTimeout(400);
		await page.screenshot({ path: join(dir, `locum-${name}-${label}.png`), fullPage: true });
	}
	await page.emulateMedia({ colorScheme: null });
	await page.setViewportSize({ width: 1280, height: 720 });
}

/** axe in both themes at desktop and phone width, and nothing that scrolls the page sideways. */
export async function expectAccessible(page: Page, name: string) {
	await expectNoAxeViolations(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await expectNoAxeViolations(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.setViewportSize({ width: 1280, height: 720 });
	await shoot(page, name);
}

/** The Monday at least three weeks away, and the day after it (`YYYY-MM-DD`). */
export function missionDays(): [string, string] {
	const monday = new Date();
	monday.setUTCDate(monday.getUTCDate() + 21 + ((8 - monday.getUTCDay()) % 7));
	const tuesday = new Date(monday);
	tuesday.setUTCDate(monday.getUTCDate() + 1);
	return [monday.toISOString().slice(0, 10), tuesday.toISOString().slice(0, 10)];
}

export async function fillDate(page: Page, label: string, day: string) {
	const field = main(page).getByLabel(label, { exact: true });
	await field.fill(day);
	await field.press("Tab");
}

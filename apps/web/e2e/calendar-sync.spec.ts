import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { DAV_ACCOUNT, type DavServer, davServer } from "../src/test/calendar-server";
import { E2E_BOOKING_ENV } from "./booking-env";
import { ownClientAddress } from "./booking-helpers";
import { expectFieldError } from "./field-error";
import {
	createProAccount,
	expectNoAxeViolations,
	pageAgendaUntil,
	resetPractitioner,
	testDb,
} from "./pro";

/*
 * The practitioner's own calendar in the booking settings (FEATURE_CALENDAR_SYNC), on a server of
 * its own that may reach this machine's private network, where a synthetic CalDAV account answers
 * over TLS. The owner of a fictitious practitioner links it, chooses what is read and written, sees
 * the overlap in the agenda, then removes it. The other servers run without the feature: nothing
 * of it shows there. That server also has a synthetic client at Google, whose pages are answered by
 * the browser's own routes: nobody is ever asked anything. axe at 390 px and on the desktop, light
 * and dark.
 */

const PRACTITIONER = { rpps: "19999992928", name: "Agenda Fictif" };
const SETTINGS = "/fr/pro/agenda/reglages";
const WORK = "/dav/calendars/ada/work/";
const REFUSED =
	"Cette adresse ne peut pas être utilisée : elle doit commencer par https:// et mener à un serveur public.";

// After the servers of playwright.config.ts and those of locum.spec.ts and locum-statements.spec.ts.
const port = Number(process.env.E2E_PORT ?? 3100) + 5;
const origin = `http://localhost:${port}`;

/** Address of this machine on its private network, if it has one. */
const lan = Object.values(networkInterfaces())
	.flatMap((addresses) => addresses ?? [])
	.find(
		({ family, internal, address }) =>
			family === "IPv4" &&
			!internal &&
			/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address),
	)?.address;

test.describe.configure({ mode: "serial" });
test.skip(!lan, "This machine has no private network address for the synthetic calendar server");

let owner: { context: BrowserContext; page: Page } | undefined;
let dav: DavServer | undefined;
let server: ChildProcess | undefined;
let folder = "";
let target: Awaited<ReturnType<typeof seed>> | undefined;
/** Tomorrow at 9:00 UTC. */
const start = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + 33 * 3_600_000);

const page = () => {
	if (!owner) throw new Error("The account is set up before the tests");
	return owner.page;
};
const account = () => {
	if (!dav || !lan) throw new Error("The calendar server is started before the tests");
	return { dav, address: dav.origin(lan) };
};
const section = () => page().getByRole("region", { name: "Votre propre agenda" });

/** The page claimed, with one open calendar and an appointment tomorrow. */
async function seed(email: string) {
	const sql = testDb();
	try {
		return await sql.begin(async (tx) => {
			const organizationId = randomUUID();
			const [practitioner] = await tx<{ id: number; siteId: number }[]>`
				SELECT p.id, a.site_id AS "siteId" FROM directory.practitioners p
				JOIN directory.activities a ON a.practitioner_id = p.id AND a.is_primary
				WHERE p.national_id = ${PRACTITIONER.rpps}
			`;
			const [user] = await tx<{ id: string }[]>`
				SELECT id FROM directory."user" WHERE email = ${email}
			`;
			if (!practitioner || !user) throw new Error("Seed: practitioner or account missing");
			await tx`
				INSERT INTO directory.organization (id, name, slug)
				VALUES (${organizationId}, ${PRACTITIONER.name}, ${`calendar-${organizationId}`})
			`;
			await tx`
				INSERT INTO directory.member (id, organization_id, user_id, role)
				VALUES (${randomUUID()}, ${organizationId}, ${user.id}, 'owner')
			`;
			await tx`
				INSERT INTO directory.claims (id, practitioner_id, user_id, status, verified_at, decided_at)
				VALUES (${randomUUID()}, ${practitioner.id}, ${user.id}, 'verified', now(), now())
			`;
			await tx`
				UPDATE directory.practitioners SET claim_status = 'claimed', owner_org_id = ${organizationId}
				WHERE id = ${practitioner.id}
			`;
			const [calendar] = await tx<{ id: string }[]>`
				INSERT INTO care.calendars (organization_id, practitioner_id, site_id, time_zone, status,
					opened_at)
				VALUES (${organizationId}, ${practitioner.id}, ${practitioner.siteId}, 'Europe/Paris', 'open',
					now())
				RETURNING id
			`;
			const end = new Date(start.getTime() + 1_800_000);
			await tx`
				INSERT INTO care.appointments (id, organization_id, calendar_id, practitioner_id, kind,
					type_name, starts_at, ends_at, occupied_from, occupied_until, status, revision, source,
					booked_at)
				VALUES (${randomUUID()}, ${organizationId}, ${calendar?.id ?? null}, ${practitioner.id},
					'appointment', 'Consultation', ${start}, ${end}, ${start}, ${end}, 'confirmed', 1,
					'practice', now())
			`;
			return { organizationId, calendarId: calendar?.id };
		});
	} finally {
		await sql.end();
	}
}

/** axe in both themes at both sizes, and the design review captures (E2E_SCREENSHOTS_DIR). */
async function review(name: string) {
	const current = page();
	for (const [label, size] of [
		["mobile", { width: 390, height: 844 }],
		["desktop", { width: 1440, height: 900 }],
	] as const) {
		await current.setViewportSize(size);
		await expectNoAxeViolations(current);
		const dir = process.env.E2E_SCREENSHOTS_DIR;
		if (!dir) continue;
		mkdirSync(dir, { recursive: true });
		for (const colorScheme of ["light", "dark"] as const) {
			await current.emulateMedia({ colorScheme });
			await current.waitForTimeout(400);
			const path = join(dir, `${name}-${label}-${colorScheme}.png`);
			if ((await section().count()) > 0) await section().screenshot({ path });
			else await current.screenshot({ path });
		}
		await current.emulateMedia({ colorScheme: null });
	}
}

test.beforeAll(async ({ browser, request, baseURL }) => {
	test.setTimeout(180_000);
	if (!lan) return;
	dav = await davServer([lan]);
	const utc = (date: Date) =>
		date
			.toISOString()
			.replace(/\.\d+Z$/, "Z")
			.replace(/[-:]/g, "");
	dav.calendars.set(WORK, {
		name: "Travail",
		writable: true,
		tag: 1,
		events: new Map([
			[
				"meeting.ics",
				`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:meeting\r\nDTSTART:${utc(start)}\r\nDURATION:PT1H\r\nSUMMARY:Synthetic\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
			],
		]),
	});
	dav.calendars.set("/dav/calendars/ada/home/", {
		name: "Maison",
		writable: false,
		tag: 1,
		events: new Map(),
	});

	await resetPractitioner(PRACTITIONER.rpps);
	const context = await browser.newContext();
	const first = await context.newPage();
	owner = { context, page: first };
	await ownClientAddress(first);
	const { email } = await createProAccount(first, request, {
		name: PRACTITIONER.name,
		baseURL: baseURL as string,
	});
	target = await seed(email);

	folder = mkdtempSync(join(tmpdir(), "apercura-e2e-ca-"));
	const authority = join(folder, "ca.pem");
	writeFileSync(authority, dav.network.ca ?? "");
	// In a group of its own, stopped as one: `bun run` starts the server as its child.
	server = spawn("bun", ["run", "start", "--port", String(port)], {
		env: {
			...process.env,
			...E2E_BOOKING_ENV,
			SKIP_ENV_VALIDATION: "1",
			TRUSTED_PROXY_COUNT: "1",
			// The session opened on the other server: same site, same secret, same database.
			APP_URL: origin,
			BETTER_AUTH_URL: origin,
			// Same build as the first server: no page of this one on the disk (notifications-env.ts).
			CACHE_DISK_MIN_FREE_MB: "10000000",
			FEATURE_CALENDAR_SYNC: "true",
			CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS: "true",
			NODE_EXTRA_CA_CERTS: authority,
			// One provider configured, the other not.
			CALENDAR_GOOGLE_CLIENT_ID: "e2e-synthetic-client",
			CALENDAR_GOOGLE_CLIENT_SECRET: "e2e-synthetic-secret",
			CALENDAR_MICROSOFT_CLIENT_ID: "",
			CALENDAR_MICROSOFT_CLIENT_SECRET: "",
		},
		stdio: "ignore",
		detached: true,
	});
	await expect(async () => {
		expect((await fetch(`${origin}/fr/pro/connexion`)).status).toBe(200);
	}).toPass({ timeout: 60_000 });
});

test.afterAll(async () => {
	if (server?.pid) process.kill(-server.pid, "SIGTERM");
	await owner?.context.close();
	await dav?.close();
	if (folder) rmSync(folder, { recursive: true });
});

test("nothing of it shows without the feature", async ({ baseURL }) => {
	await page().goto(SETTINGS);
	await expect(page().getByRole("region", { name: "Flux d’agenda privé" })).toBeVisible();
	await expect(section()).toHaveCount(0);
	await expect(page().getByRole("link", { name: "Votre propre agenda" })).toHaveCount(0);
	const input = encodeURIComponent(JSON.stringify({ json: target }));
	const answer = await page().request.get(`${baseURL}/api/trpc/calendarSync.status?input=${input}`);
	expect(answer.status()).toBe(404);
});

test("an address that cannot be used is refused, next to its field", async () => {
	await page().goto(`${origin}${SETTINGS}`);
	await expect(section().getByText("Jamais les titres, les lieux")).toBeVisible();
	await review("calendar-sync-empty");

	const address = section().getByLabel("Adresse iCalendar privée", { exact: true });
	await section().getByRole("button", { name: "Relier cet agenda" }).click();
	await expectFieldError(address, "Remplissez ce champ.");
	for (const refused of ["http://calendar.test/a.ics", "https://127.0.0.1/a.ics"]) {
		await address.fill(refused);
		await section().getByRole("button", { name: "Relier cet agenda" }).click();
		await expectFieldError(address, REFUSED);
		await expect(address).toBeFocused();
	}
});

test("the owner is sent to Google for what they asked, and comes back to a plain answer", async () => {
	test.setTimeout(90_000);
	const asked: URL[] = [];
	await page().route("https://accounts.google.com/**", async (route) => {
		asked.push(new URL(route.request().url()));
		await route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><html lang=en><title>Synthetic consent</title><h1>Synthetic consent</h1>",
		});
	});
	await page().goto(`${origin}${SETTINGS}`);
	// Only the provider this server has a client for.
	await expect(section().getByRole("radio", { name: "Un compte Google" })).toBeVisible();
	await expect(section().getByRole("radio", { name: /Microsoft/ })).toHaveCount(0);
	const choose = () => section().getByText("Un compte Google", { exact: true }).click();
	const leave = async () => {
		await section().getByRole("button", { name: "Continuer avec Google" }).click();
		await expect(page().getByRole("heading", { name: "Synthetic consent" })).toBeVisible();
		const url = asked.at(-1);
		if (!url) throw new Error("Google was not asked");
		return url.searchParams;
	};
	const comeBack = (query: Record<string, string>) =>
		page().goto(`${origin}/api/pro/calendar-account/google?${new URLSearchParams(query)}`);

	await choose();
	await expect(section().getByText(/Les titres de vos événements ne sont jamais/)).toBeVisible();
	await review("calendar-account-google");
	const reading = await leave();
	expect(reading.get("redirect_uri")).toBe(`${origin}/api/pro/calendar-account/google`);
	expect(reading.get("code_challenge_method")).toBe("S256");
	expect(reading.get("scope")).not.toContain("calendar.app.created");

	// "Back" finds the button working again; writing is one more permission, asked only then.
	await page().goBack();
	await choose();
	await section().getByText("Écrire aussi mes rendez-vous dans un agenda séparé").click();
	const writing = await leave();
	expect(writing.get("scope")).toContain("calendar.app.created");

	// Refused on Google's page.
	await comeBack({ state: writing.get("state") ?? "", error: "access_denied" });
	await expect(section().getByText(/^Vous n’avez pas autorisé l’accès/)).toBeVisible();
	await expect(page()).toHaveURL(/\/fr\/pro\/agenda\/reglages#settings-sync$/);
	await review("calendar-account-denied");

	// The same return a second time, or one nobody asked for.
	for (const state of [writing.get("state") ?? "", "made-up"]) {
		await comeBack({ state, code: "synthetic" });
		await expect(section().getByText(/^Cette demande a pris trop de temps/)).toBeVisible();
	}
	const other = await page().request.get(`${origin}/api/pro/calendar-account/microsoft`);
	expect(other.status()).toBe(404);
	await page().unroute("https://accounts.google.com/**");
});

test("the owner links a CalDAV account, chooses its calendars and sees the overlap", async () => {
	test.setTimeout(120_000);
	const { dav: remote, address } = account();
	await section().getByText("Un compte CalDAV").click();
	await section().getByLabel("Adresse du serveur", { exact: true }).fill(address);
	await section().getByLabel("Nom d’utilisateur", { exact: true }).fill(DAV_ACCOUNT.username);
	const password = section().getByLabel("Mot de passe d’application", { exact: true });
	await password.fill("wrong");
	await section().getByRole("button", { name: "Relier cet agenda" }).click();
	await expectFieldError(password, "Le serveur a refusé l’accès.");
	await review("calendar-sync-refused");
	await password.fill(DAV_ACCOUNT.password);
	await section().getByRole("button", { name: "Relier cet agenda" }).click();

	await expect(section().getByText("Aucun agenda n’est encore lu.")).toBeVisible();
	await section().getByRole("checkbox", { name: "Travail" }).check();
	const write = section().getByRole("radiogroup", { name: "Écrire mes rendez-vous" });
	// A calendar shared read-only is not offered.
	await expect(write.getByRole("radio")).toHaveCount(2);
	await expect(write.getByRole("radio", { name: "Ne rien écrire" })).toBeChecked();
	await write.getByText("Travail").click();
	await expect(section().getByRole("switch", { name: "Ajouter le motif" })).not.toBeChecked();
	await review("calendar-sync-choice");
	await section().getByRole("button", { name: "Enregistrer ces choix" }).click();

	await expect(section().getByText("Relié à votre compte CalDAV, 1 agenda lu.")).toBeVisible();
	await expect(section().getByText(/1 moment occupé à venir/)).toBeVisible();
	await review("calendar-sync-linked");
	// The appointment already taken is written, without its type nor anyone.
	const written = () =>
		[...(remote.calendars.get(WORK)?.events.values() ?? [])].filter((ics) =>
			ics.includes("SUMMARY:Rendez-vous\r\n"),
		);
	await expect.poll(() => written().length).toBe(1);

	await page().goto(`${origin}/fr/pro/agenda`);
	const entry = page().getByRole("gridcell", {
		name: /chevauche l’agenda personnel du praticien/,
	});
	await pageAgendaUntil(page(), entry, { next: "Semaine suivante", max: 1 });
	await entry.first().click();
	await expect(
		page().getByRole("dialog").getByText("Le rendez-vous est maintenu : modifiez l’un ou l’autre."),
	).toBeVisible();
	await review("calendar-sync-agenda");
});

test("a calendar that stops answering says so, and is removed at once", async () => {
	const { dav: remote } = account();
	await page().goto(`${origin}${SETTINGS}`);
	remote.outage = { status: 503 };
	await section().getByRole("button", { name: "Actualiser maintenant" }).click();
	await expect(section().getByText("Ce serveur ne répond pas correctement.")).toBeVisible();
	await expect(section().getByText("Votre agenda n’a pas pu être lu.")).toBeVisible();
	await expect(section().getByText(/bloquent les réservations jusqu’à leur fin/)).toBeVisible();
	await review("calendar-sync-failing");

	await section().getByRole("button", { name: "Retirer cet agenda" }).click();
	await expect(section().getByText(/^Agenda retiré/)).toBeVisible();
	await expect(section().getByRole("button", { name: "Relier cet agenda" })).toBeVisible();
	const sql = testDb();
	try {
		const left = await sql`
			SELECT 1 FROM care.calendar_links l
			JOIN directory.practitioners p ON p.id = l.practitioner_id
			WHERE p.national_id = ${PRACTITIONER.rpps}
		`;
		expect(left).toHaveLength(0);
	} finally {
		await sql.end();
	}
});

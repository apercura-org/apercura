import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { fillDetails, ownClientAddress, panel, patient, pickFirstSlot } from "./booking-helpers";
import { BOOKING_PRACTITIONERS } from "./booking-seed";

/*
 * "No tracking" (#316), the promise of the home's pillar, the about page and every privacy notice,
 * held in a real browser on a sample of public pages across markets: the homes, listings,
 * practitioner and facility pages, the search, the about and privacy pages, the booking panel.
 *
 * - No cookie: none in the browser, no `Set-Cookie` from the site. The one cookie a patient can
 *   get is the booking's, strictly necessary, set when the booking form is sent (tested below).
 * - No third party: every request goes to the site's own origin. The map tiles are the one
 *   exception the privacy notices name: their origin is the only other one the page's
 *   Content-Security-Policy allows (`NEXT_PUBLIC_MAP_STYLE_URL`), it is only reached by a page
 *   that shows a map, never for a script, and it cannot set a cookie (stubbed here, with one).
 * - Nothing stored on the device by the site's code but the keys below, each disclosed in the
 *   privacy notices (`Institutional.noTracking`); no IndexedDB, no Cache Storage.
 *
 * It holds with the audience measurement off (the e2e build) and on: build and start the app with
 * UMAMI_URL (any address, e.g. a dummy path on the app's own origin) and UMAMI_WEBSITE_ID set, and
 * the same tests also check that the tracker is the site's own `/pulse.js`, that its beacons go to
 * `/api/pulse` only, and that neither carries nor sets a cookie.
 */

/** The storage keys the site's code may write, and why: each is named in the privacy notices. */
const ALLOWED_STORAGE: Readonly<Record<string, string>> = {
	// The light or dark theme the visitor chose in the footer (~/lib/theme.ts), never sent.
	"apercura-theme": "localStorage",
};

/** The sample: every kind of public page, in several markets and languages. */
const PAGES = [
	{ name: "the international home", path: "/" },
	{ name: "France's home", path: "/fr" },
	{ name: "a French listing", path: "/fr/medecin-generaliste/75-paris" },
	// Located by FINESS+: its page shows a map.
	{ name: "a French practitioner with a map", path: "/fr/praticien/fanny-placebo-19999990088" },
	{
		name: "a French practitioner who takes bookings",
		path: `/fr/praticien/${BOOKING_PRACTITIONERS.direct.slug}`,
	},
	{ name: "France's about page", path: "/fr/a-propos" },
	{ name: "France's privacy policy", path: "/fr/confidentialite" },
	{ name: "the locum fee split calculator", path: "/fr/remplacement/calcul-retrocession" },
	{ name: "the page of a town's list for other sites", path: "/fr/sur-votre-site" },
	{ name: "the replacement contract generator", path: "/fr/remplacement/contrat" },
	{ name: "the practices to take over", path: "/fr/remplacement/cabinets-a-reprendre" },
	{ name: "the API for professionals' software", path: "/fr/api" },
	{ name: "the objection to commercial contact", path: "/fr/opposition-demarchage" },
	{ name: "the open data files", path: "/fr/donnees-ouvertes" },
	{ name: "Austria's home", path: "/at" },
	{ name: "an Austrian listing", path: "/at/allgemeinmedizin/wien" },
	{ name: "an Austrian doctor", path: "/at/arzt/anna-beispiel-w900001" },
	{ name: "a UK GP practice", path: "/gb/practice/the-example-surgery-a99001" },
	{ name: "a UK listing", path: "/gb/gp-practices/stockton-on-tees" },
	{
		name: "a German hospital",
		path: "/de/einrichtung/universitaetsklinikum-beispielstadt-campus-nord-k7f80f63906",
	},
	{ name: "a Polish hospital", path: "/pl/placowka/szpital-przykladowy-900001" },
	{ name: "a Swedish listing", path: "/se/apoteken/stockholms-lan/stockholm" },
	{ name: "a Belgian care home, in Dutch", path: "/be/zorglocatie/wzc-voorbeeldhof-v99910" },
	{ name: "Belgium's home, in French", path: "/be-fr" },
	{ name: "a Danish pharmacy", path: "/dk/virksomhed/koebenhavn-eksempel-apotek-ap9001" },
	{ name: "Denmark's privacy policy", path: "/dk/privatliv" },
	{ name: "a Slovak pharmacy", path: "/sk/zariadenie/lekaren-priklad-bl99001" },
	{ name: "Slovakia's privacy policy", path: "/sk/ochrana-osobnych-udajov" },
	{ name: "an Icelandic pharmacy", path: "/is/starfsstod/daemaapotek-reykjavik-1-aa7f96ece12" },
	{ name: "Iceland's privacy policy", path: "/is/personuvernd" },
] as const;

/** An empty map style: the map draws without the tile server, which tries to set a cookie. */
const STUB_STYLE = {
	version: 8,
	sources: {},
	layers: [{ id: "background", type: "background", paint: { "background-color": "#eeeeee" } }],
};

/** The origins besides the site's own that the page's policy lets the browser reach: the map's. */
function mapOriginsOf(policy: string): string[] {
	const connect = policy
		.split(";")
		.map((directive) => directive.trim().split(/\s+/))
		.find(([name]) => name === "connect-src");
	return (connect ?? []).slice(1).filter((source) => /^https?:\/\//.test(source));
}

/** Whether the audience measurement is on in the app under test (`/pulse.js` is a 404 when off). */
async function audienceOn(request: APIRequestContext): Promise<boolean> {
	const on = (await request.get("/pulse.js")).ok();
	// A run given the measurement's variables must measure, or it would prove nothing.
	if (process.env.UMAMI_URL && process.env.UMAMI_WEBSITE_ID) expect(on).toBe(true);
	return on;
}

interface Visit {
	/** Requests to any origin but the site's: URL and resource type. */
	foreign: { url: string; type: string }[];
	/** The site's own responses that tried to set a cookie. */
	setCookies: string[];
	/** The beacons of the audience measurement, with the cookie header they carried. */
	beacons: { url: string; cookie: string | undefined }[];
	/** Whether the tracker loaded, from where. */
	trackers: string[];
}

/**
 * Watches a page from its first request: records what leaves for another origin and what tries to
 * set a cookie, stubs the map's tile server (with a `Set-Cookie` the browser must drop) and blocks
 * anything else foreign, and logs every storage key the page's scripts write.
 */
async function watch(page: Page, origin: string): Promise<Visit> {
	const visit: Visit = { foreign: [], setCookies: [], beacons: [], trackers: [] };
	page.on("request", (request) => {
		const url = request.url();
		if (url.startsWith("data:") || url.startsWith("blob:")) return;
		const { origin: from, pathname } = new URL(url);
		if (from !== origin) visit.foreign.push({ url, type: request.resourceType() });
		else if (pathname === "/api/pulse")
			visit.beacons.push({ url, cookie: request.headers().cookie });
		else if (pathname === "/pulse.js") visit.trackers.push(url);
	});
	page.on("response", async (response) => {
		if (new URL(response.url()).origin !== origin) return;
		const cookie = await response.headerValue("set-cookie").catch(() => null);
		if (cookie) visit.setCookies.push(`${response.url()}: ${cookie}`);
	});
	await page.route(
		(url) => url.origin !== origin && url.protocol.startsWith("http"),
		async (route) => {
			const url = new URL(route.request().url());
			if (url.pathname.includes("/styles/")) {
				await route.fulfill({
					json: STUB_STYLE,
					headers: {
						"access-control-allow-origin": origin,
						"set-cookie": "tile_tracker=1; Path=/; Max-Age=3600; SameSite=None; Secure",
					},
				});
			} else {
				await route.abort();
			}
		},
	);
	// Every write to localStorage and sessionStorage, by any script of the page.
	await page.addInitScript(() => {
		const written: string[] = [];
		(window as unknown as { __storageWrites: string[] }).__storageWrites = written;
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key: string, value: string) {
			written.push(`${this === window.sessionStorage ? "sessionStorage" : "localStorage"}:${key}`);
			return setItem.call(this, key, value);
		};
	});
	return visit;
}

/** What the page holds on the device once it has run. */
async function deviceState(page: Page) {
	return page.evaluate(async () => {
		const databases = indexedDB.databases ? await indexedDB.databases() : [];
		const cacheNames = "caches" in window ? await caches.keys() : [];
		return {
			writes: (window as unknown as { __storageWrites?: string[] }).__storageWrites ?? [],
			local: Object.keys(localStorage),
			session: Object.keys(sessionStorage),
			documentCookie: document.cookie,
			databases: databases.map((database) => database.name ?? ""),
			caches: cacheNames,
		};
	});
}

/** Loads the page, scrolls to its end (lazy maps load near the viewport) and lets it settle. */
async function browse(page: Page, path: string) {
	const response = await page.goto(path);
	expect(response?.status(), path).toBe(200);
	await page.waitForLoadState("networkidle");
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	const maps = page.locator(".apercura-map");
	for (const map of await maps.all()) {
		await map.scrollIntoViewIfNeeded();
		await expect(map).toHaveAttribute("data-status", /ready|failed/);
	}
	await page.waitForLoadState("networkidle");
	return { policy: response?.headers()["content-security-policy"] ?? "", maps: await maps.count() };
}

/** The policy and the number of maps of the page the browser shows now. */
async function shown(page: Page, request: APIRequestContext) {
	const response = await request.get(page.url());
	return {
		policy: response.headers()["content-security-policy"] ?? "",
		maps: await page.locator(".apercura-map").count(),
	};
}

/** The checks every visit must pass, whatever the page and whether the measurement is on. */
async function expectNoTracking(
	page: Page,
	visit: Visit,
	options: { policy: string; maps: number; measured: boolean; trackerExpected: boolean },
) {
	// No cookie at all: none stored, none set by the site, none readable by scripts.
	expect(await page.context().cookies()).toEqual([]);
	expect(visit.setCookies).toEqual([]);
	const device = await deviceState(page);
	expect(device.documentCookie).toBe("");

	// No third party: only the map's tile server, only on a page that shows a map, never a script.
	const mapOrigins = mapOriginsOf(options.policy);
	expect(mapOrigins.length).toBeLessThanOrEqual(1);
	if (options.maps === 0) {
		expect(visit.foreign).toEqual([]);
	}
	for (const { url, type } of visit.foreign) {
		expect(mapOrigins, url).toContain(new URL(url).origin);
		expect(["fetch", "xhr", "image"], `${type} ${url}`).toContain(type);
	}

	// Nothing on the device but the keys the privacy notices name.
	for (const write of device.writes) {
		const [area, key = ""] = write.split(":");
		expect(ALLOWED_STORAGE[key], write).toBe(area);
	}
	for (const key of [...device.local, ...device.session]) {
		expect(Object.keys(ALLOWED_STORAGE), key).toContain(key);
	}
	expect(device.databases).toEqual([]);
	expect(device.caches).toEqual([]);

	// The audience measurement, when on: the site's own script and endpoint, without a cookie.
	if (options.measured) {
		if (options.trackerExpected) {
			expect(visit.trackers.length).toBeGreaterThan(0);
			await expect.poll(() => visit.beacons.length).toBeGreaterThan(0);
		}
		for (const beacon of visit.beacons) expect(beacon.cookie, beacon.url).toBeUndefined();
	} else {
		expect(visit.trackers).toEqual([]);
		expect(visit.beacons).toEqual([]);
	}
}

for (const { name, path } of PAGES) {
	test(`${name} sets no cookie, reaches no third party and stores nothing`, async ({
		page,
		request,
		baseURL,
	}) => {
		const origin = new URL(baseURL ?? "http://localhost").origin;
		const measured = await audienceOn(request);
		const visit = await watch(page, origin);
		const { policy, maps } = await browse(page, path);
		await expectNoTracking(page, visit, { policy, maps, measured, trackerExpected: true });
	});
}

test("the map is the one other origin, and its server cannot set a cookie", async ({
	page,
	baseURL,
}) => {
	const origin = new URL(baseURL ?? "http://localhost").origin;
	const visit = await watch(page, origin);
	const { policy, maps } = await browse(page, "/fr/praticien/fanny-placebo-19999990088");
	expect(maps).toBeGreaterThan(0);
	const [mapOrigin] = mapOriginsOf(policy);
	expect(mapOrigin).toBeDefined();
	// The style came from the tile server with a Set-Cookie; the browser kept nothing.
	expect(visit.foreign.map(({ url }) => new URL(url).origin)).toContain(mapOrigin);
	expect(await page.context().cookies()).toEqual([]);
});

test("searching from the homes sets no cookie and reaches no third party", async ({
	page,
	request,
	baseURL,
}) => {
	const origin = new URL(baseURL ?? "http://localhost").origin;
	const measured = await audienceOn(request);
	const visit = await watch(page, origin);
	for (const [home, who, where] of [
		["/fr", "Essai", "75015"],
		["/at", "Beispiel", "Wien"],
	] as const) {
		await page.goto(home);
		const form = page.locator("search form[data-hero]");
		// Typing opens the suggestions, which are fetched from the site.
		await form.locator('input[name="quoi"]').pressSequentially(who, { delay: 30 });
		await form.locator('input[name="ou"]').fill(where);
		await form.locator('input[name="ou"]').press("Enter");
		await page.waitForURL(/quoi=/);
		await page.waitForLoadState("networkidle");
	}
	await expectNoTracking(page, visit, {
		...(await shown(page, request)),
		measured,
		trackerExpected: true,
	});
});

test("the theme is the one key the site keeps on the device, and it is never sent", async ({
	page,
	baseURL,
}) => {
	const origin = new URL(baseURL ?? "http://localhost").origin;
	const sent: string[] = [];
	page.on("request", (request) => {
		const headers = request.headers();
		sent.push(`${request.url()} ${headers.cookie ?? ""} ${request.postData() ?? ""}`);
	});
	const visit = await watch(page, origin);
	await page.goto("/fr");
	await page.getByRole("radiogroup", { name: "Thème" }).getByText("Sombre").click();
	await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
	await page.goto("/fr/a-propos");
	await page.waitForLoadState("networkidle");

	const device = await deviceState(page);
	expect(device.local).toEqual(["apercura-theme"]);
	expect(device.session).toEqual([]);
	expect(await page.context().cookies()).toEqual([]);
	expect(visit.setCookies).toEqual([]);
	// The choice stays in the browser: no request carries it.
	expect(sent.filter((line) => /apercura-theme|theme=dark/.test(line))).toEqual([]);
});

test("the about page and the privacy policy say it, and link to each other", async ({ page }) => {
	await page.goto("/fr/a-propos");
	// Role queries: a client navigation keeps the previous page in the document, hidden.
	const about = page.getByRole("region", { name: "Aucun pistage" });
	await expect(about.getByRole("listitem")).toHaveCount(6);
	await about.getByRole("link", { name: "Politique de confidentialité" }).click();
	await expect(page).toHaveURL(/\/fr\/confidentialite$/);
	await expect(page.getByRole("heading", { level: 1, name: "Confidentialité" })).toBeVisible();
	const privacy = page.getByRole("region", { name: "Aucun pistage" });
	await expect(privacy).toContainText("stockage local du navigateur");
	// The cookies it names are the ones the site sets: never a language cookie.
	await expect(page.getByRole("main")).not.toContainText("langue choisie");
});

test("opening the booking panel sets no cookie; sending the form sets the one disclosed", async ({
	page,
	request,
	baseURL,
}) => {
	const origin = new URL(baseURL ?? "http://localhost").origin;
	const measured = await audienceOn(request);
	await ownClientAddress(page);
	const visit = await watch(page, origin);
	await page.goto(`/fr/praticien/${BOOKING_PRACTITIONERS.direct.slug}`);
	await page.getByRole("link", { name: "Prendre rendez-vous" }).click();
	const dialog = panel(page);
	await expect(dialog).toBeVisible();
	await dialog.getByText("Consultation", { exact: true }).click();
	await dialog.getByRole("button", { name: "Continuer" }).click();
	await pickFirstSlot(page);
	await dialog.getByRole("button", { name: "Continuer" }).click();
	await fillDetails(page, patient("no-tracking"));
	await page.waitForLoadState("networkidle");

	// Up to here, the booking start is browsing: nothing stored, nothing foreign.
	await expectNoTracking(page, visit, {
		...(await shown(page, request)),
		measured,
		trackerExpected: false,
	});

	// Sending the form holds the time: one strictly necessary cookie, scoped to the booking API.
	await dialog.getByRole("button", { name: "Recevoir mon code" }).click();
	await expect(dialog.getByRole("heading", { name: "Saisissez votre code" })).toBeVisible({
		timeout: 20_000,
	});
	const cookies = await page.context().cookies();
	expect(cookies.map((cookie) => cookie.name)).toEqual(["apercura_booking"]);
	expect(visit.setCookies).toHaveLength(1);
	const [booking] = cookies;
	expect(booking?.httpOnly).toBe(true);
	expect(booking?.sameSite).toBe("Strict");
	expect(booking?.path).toBe("/api/trpc");
	// At most 24 hours, as the privacy policy says.
	expect((booking?.expires ?? 0) * 1000 - Date.now()).toBeLessThanOrEqual(24 * 3600 * 1000);
});

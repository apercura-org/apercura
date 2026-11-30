import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
	audienceConfig,
	audienceEvent,
	audienceHit,
	audiencePath,
	audienceReferrer,
	audienceScript,
	TRACKER_EXCLUDED_SOURCE,
} from "./audience";

const WEBSITE = "4f2b8c1e-3a5d-4e6f-9a0b-1c2d3e4f5a6b";

describe("audienceConfig", () => {
	it("is off unless both variables are set and valid", () => {
		expect(audienceConfig({})).toBeNull();
		expect(audienceConfig({ UMAMI_URL: "https://stats.example.org" })).toBeNull();
		expect(audienceConfig({ UMAMI_WEBSITE_ID: WEBSITE })).toBeNull();
		expect(audienceConfig({ UMAMI_URL: "", UMAMI_WEBSITE_ID: WEBSITE })).toBeNull();
		expect(
			audienceConfig({ UMAMI_URL: "https://stats.example.org", UMAMI_WEBSITE_ID: "site" }),
		).toBeNull();
		expect(
			audienceConfig({ UMAMI_URL: "ftp://stats.example.org", UMAMI_WEBSITE_ID: WEBSITE }),
		).toBe(null);
	});

	it("keeps Umami's origin and base path, without a trailing slash", () => {
		expect(
			audienceConfig({ UMAMI_URL: "https://stats.example.org/", UMAMI_WEBSITE_ID: WEBSITE }),
		).toEqual({ url: "https://stats.example.org", websiteId: WEBSITE });
		expect(
			audienceConfig({ UMAMI_URL: "http://umami:3000/umami/", UMAMI_WEBSITE_ID: WEBSITE }),
		).toEqual({ url: "http://umami:3000/umami", websiteId: WEBSITE });
	});
});

describe("audiencePath", () => {
	it("keeps the public pages' paths, practitioners' and listings' included", () => {
		for (const path of [
			"/",
			"/fr",
			"/fr/praticien/camille-exemple-19999990013",
			"/fr/psychiatre/75-paris",
			"/fr/etablissement/centre-hospitalier-fictif-2a9999001",
			"/fr-en/search",
			"/fr/pro",
			"/gb/pro",
			"/fr/guides/trouver-un-medecin-traitant",
			"/ch-fr/pharmacies/geneve",
		]) {
			expect(audiencePath(path), path).toBe(path);
		}
	});

	it("drops the query string and the fragment: search terms never leave", () => {
		expect(audiencePath("/fr/recherche?quoi=ivg&ou=paris")).toBe("/fr/recherche");
		expect(audiencePath("/fr-en/search?quoi=hiv+test&ou=lyon&page=2")).toBe("/fr-en/search");
		expect(audiencePath("/fr/psychiatre/75-paris?pres=48.85,2.35")).toBe("/fr/psychiatre/75-paris");
		expect(audiencePath("/fr/praticien/camille-exemple-19999990013#rendez-vous")).toBe(
			"/fr/praticien/camille-exemple-19999990013",
		);
		expect(audiencePath("/fr/praticien/x?rendez-vous=1")).toBe("/fr/praticien/x");
	});

	it("never measures the practitioner space, accounts, the appointment page or the gallery", () => {
		for (const path of [
			"/fr/pro/connexion",
			"/fr/pro/inscription",
			"/fr/pro/agenda",
			"/fr/pro/agenda/rendez-vous/12345",
			"/fr/pro/securite",
			"/FR/PRO/compte",
			"/fr-en/pro/connexion",
			"/gb/pro/agenda",
			"/ch-fr/pro/connexion",
			"/fr/rdv",
			"/fr/rdv/",
			"/fr/rdv#token=abc",
			"/fr-de/rdv",
			"/ie/rdv",
			"/fr/_ui",
			"/fr/%5Fui",
		]) {
			expect(audiencePath(path), path).toBeNull();
		}
	});

	it("never forwards the API, Next.js's files or what is not a path of ours", () => {
		for (const raw of [
			"/api/pulse",
			"/api/page-views/12",
			"/trpc/search.suggest",
			"/_next/static/chunks/main.js",
			"https://example.org/fr",
			"//example.org/fr",
			"fr/praticien",
			"",
			null,
			undefined,
			42,
			{ p: "/fr" },
			`/fr/${"a".repeat(400)}`,
		]) {
			expect(audiencePath(raw), String(raw)).toBeNull();
		}
	});

	it("drops a mistyped address that holds an email, a phone or a file number", () => {
		for (const path of [
			"/fr/jean.dupont@example.org",
			"/fr/jean.dupont%40example.org",
			"/fr/06 12 34 56 78",
			"/fr/06%2012%2034%2056%2078",
			"/fr/+33612345678",
			"/fr/praticien/0612345678",
			"/fr/1850575123456",
		]) {
			expect(audiencePath(path), path).toBeNull();
		}
		// A practitioner's public RPPS number in their page's slug stays.
		expect(audiencePath("/fr/praticien/anne-essaiaa-19999991003")).toBe(
			"/fr/praticien/anne-essaiaa-19999991003",
		);
	});
});

describe("audienceReferrer", () => {
	it("keeps another site's origin only", () => {
		expect(audienceReferrer("https://www.google.com/search?q=psychiatre+paris", "a.example")).toBe(
			"https://www.google.com",
		);
		expect(audienceReferrer("https://forum.example.net/thread/my-diagnosis", "a.example")).toBe(
			"https://forum.example.net",
		);
	});

	it("drops our own pages, other schemes and anything that is not a URL", () => {
		expect(audienceReferrer("https://a.example/fr/recherche?quoi=ivg", "a.example")).toBeNull();
		expect(audienceReferrer("android-app://com.example", "a.example")).toBeNull();
		expect(audienceReferrer("not a url", "a.example")).toBeNull();
		expect(audienceReferrer("", "a.example")).toBeNull();
		expect(audienceReferrer(undefined, "a.example")).toBeNull();
	});
});

describe("audienceEvent", () => {
	it("keeps the allowed events with the allowed data only", () => {
		expect(audienceEvent("search", { who: true, where: false, quoi: "ivg" })).toEqual({
			name: "search",
			data: { who: true, where: false },
		});
		expect(audienceEvent("search", { who: "ivg", where: "paris" })).toEqual({
			name: "search",
			data: { who: false, where: false },
		});
		expect(audienceEvent("suggestion", { type: "practitioner", slug: "x" })).toEqual({
			name: "suggestion",
			data: { type: "practitioner" },
		});
		expect(audienceEvent("country", { to: "IE" })).toEqual({ name: "country", data: { to: "IE" } });
		expect(audienceEvent("call", { phone: "0612345678" })).toEqual({ name: "call" });
		expect(audienceEvent("booking", { practitionerId: 12 })).toEqual({ name: "booking" });
		expect(audienceEvent("404", undefined)).toEqual({ name: "404" });
	});

	it("refuses unknown events and values", () => {
		expect(audienceEvent("identify", {})).toBeNull();
		expect(audienceEvent("suggestion", { type: "ivg" })).toBeNull();
		expect(audienceEvent("country", { to: "US" })).toBeNull();
		expect(audienceEvent(undefined, {})).toBeNull();
	});
});

describe("audienceHit", () => {
	it("reduces a page view to its path, the referrer's origin, the screen and the language", () => {
		expect(
			audienceHit(
				{
					p: "/fr/recherche?quoi=ivg",
					r: "https://www.qwant.com/?q=ivg+paris",
					s: "1280x720",
					l: "fr-FR",
					t: "Résultats pour ivg",
				},
				"a.example",
			),
		).toEqual({
			path: "/fr/recherche",
			referrer: "https://www.qwant.com",
			screen: "1280x720",
			language: "fr-FR",
			event: null,
		});
	});

	it("gives an event no referrer, and drops what is not ours", () => {
		expect(
			audienceHit({ p: "/fr", e: "call", r: "https://www.google.com/", s: "<b>" }, null),
		).toEqual({
			path: "/fr",
			referrer: null,
			screen: null,
			language: null,
			event: { name: "call" },
		});
		expect(audienceHit({ p: "/fr/pro/agenda", e: "booking" }, null)).toBeNull();
		expect(audienceHit({ p: "/fr", e: "custom" }, null)).toBeNull();
		expect(audienceHit("p=/fr", null)).toBeNull();
		expect(audienceHit(null, null)).toBeNull();
	});
});

/** Runs the tracker in a fake browser and returns what it posted. */
function runTracker(options: {
	path: string;
	referrer?: string;
	gpc?: boolean;
	dnt?: string;
	src?: string;
	queued?: unknown[][];
}) {
	const posts: { url: string; body: Record<string, unknown> }[] = [];
	const listeners: Record<string, ((event: unknown) => void)[]> = {};
	const location = { pathname: options.path };
	const history = {
		pushState(_state: unknown, _title: string, url: string) {
			location.pathname = new URL(url, "https://a.example").pathname;
		},
	};
	const window: Record<string, unknown> = {
		pulseq: options.queued,
		addEventListener: (type: string, listener: (event: unknown) => void) => {
			listeners[type] = [...(listeners[type] ?? []), listener];
		},
	};
	const document = {
		currentScript: { src: options.src ?? "https://a.example/pulse.js" },
		referrer: options.referrer ?? "",
		addEventListener: (type: string, listener: (event: unknown) => void) => {
			listeners[type] = [...(listeners[type] ?? []), listener];
		},
	};
	const context = {
		window,
		document,
		navigator: { language: "fr-FR", globalPrivacyControl: options.gpc, doNotTrack: options.dnt },
		location,
		history,
		screen: { width: 390, height: 844 },
		fetch: (url: string, init: { body: string; credentials: string }) => {
			expect(init.credentials).toBe("omit");
			posts.push({ url, body: JSON.parse(init.body) });
			return Promise.resolve();
		},
	};
	// The script reads `window.x` and bare globals alike: one object for both.
	Object.assign(window, context);
	runInNewContext(audienceScript(), window);
	return { posts, listeners, history, window };
}

describe("the tracker (/pulse.js)", () => {
	it("stays under 1 KB gzip", () => {
		const size = gzipSync(audienceScript()).length;
		console.info(`/pulse.js: ${audienceScript().length} B, ${size} B gzip`);
		expect(size).toBeLessThanOrEqual(1024);
	});

	it("posts the first page's path, screen, language and referrer to our origin only", () => {
		const { posts } = runTracker({
			path: "/fr/psychiatre/75-paris",
			referrer: "https://www.google.com/",
		});
		expect(posts).toEqual([
			{
				url: "/api/pulse",
				body: {
					p: "/fr/psychiatre/75-paris",
					s: "390x844",
					l: "fr-FR",
					r: "https://www.google.com/",
				},
			},
		]);
	});

	it("counts a client-side navigation to another path once, without a referrer", () => {
		const { posts, history } = runTracker({ path: "/fr", referrer: "https://www.google.com/" });
		history.pushState(null, "", "/fr/praticien/camille-exemple-19999990013");
		// The booking panel adds a query string: not a new page.
		history.pushState(null, "", "/fr/praticien/camille-exemple-19999990013?rendez-vous=1");
		expect(posts.map((post) => post.body)).toEqual([
			{ p: "/fr", s: "390x844", l: "fr-FR", r: "https://www.google.com/" },
			{ p: "/fr/praticien/camille-exemple-19999990013", s: "390x844", l: "fr-FR" },
		]);
	});

	it("sends nothing at all under Global Privacy Control or Do Not Track", () => {
		expect(runTracker({ path: "/fr", gpc: true }).posts).toEqual([]);
		expect(runTracker({ path: "/fr", dnt: "1" }).posts).toEqual([]);
		const { posts, window } = runTracker({ path: "/fr", gpc: true });
		(window.pulse as (name: string) => void)("call");
		expect(posts).toEqual([]);
	});

	it("sends nothing from the practitioner space or the appointment page", () => {
		const { posts, history } = runTracker({ path: "/fr/pro/agenda" });
		history.pushState(null, "", "/fr/rdv#token");
		expect(posts).toEqual([]);
		expect(new RegExp(TRACKER_EXCLUDED_SOURCE, "i").test("/fr-en/pro/agenda")).toBe(true);
		expect(new RegExp(TRACKER_EXCLUDED_SOURCE, "i").test("/fr-en/pro")).toBe(false);
	});

	it("counts the queued events, a 404 copy's event, phone clicks and search forms", () => {
		const { posts, listeners } = runTracker({
			path: "/fr/nulle-part",
			src: "https://a.example/pulse.js?e=404",
			queued: [["suggestion", { type: "listing" }]],
		});
		const marked = (attributes: Record<string, string>) => ({
			target: {
				closest: () => ({ getAttribute: (name: string) => attributes[name] ?? null }),
			},
		});
		for (const click of listeners.click ?? []) {
			click(marked({}));
			click(marked({ "data-pulse": "booking" }));
			click(marked({ "data-pulse": "country", "data-pulse-to": "IE" }));
		}
		const fields: Record<string, { value: string }> = { quoi: { value: "ivg" }, ou: { value: "" } };
		for (const submit of listeners.submit ?? []) {
			submit({
				target: {
					elements: { namedItem: (name: string) => fields[name] ?? null },
					querySelector: () => null,
				},
			});
		}
		expect(posts.map((post) => post.body)).toEqual([
			{ p: "/fr/nulle-part", s: "390x844", l: "fr-FR" },
			{ p: "/fr/nulle-part", e: "404" },
			{ p: "/fr/nulle-part", e: "suggestion", d: { type: "listing" } },
			{ p: "/fr/nulle-part", e: "call" },
			{ p: "/fr/nulle-part", e: "booking" },
			{ p: "/fr/nulle-part", e: "country", d: { to: "IE" } },
			{ p: "/fr/nulle-part", e: "search", d: { who: true, where: false } },
		]);
		// Never the text searched.
		expect(JSON.stringify(posts)).not.toContain("ivg");
	});
});

import { describe, expect, it, vi } from "vitest";
import { browserEvent, browserOf, forwardEvent, parseBrowserReport, parseStack } from "./relay";

const ORIGIN = "https://annuaire.example.org";

const CHROME_STACK = `TypeError: Cannot read properties of undefined (reading 'slots')
    at renderSlots (https://annuaire.example.org/_next/static/chunks/app-123.js?v=1:1:2345)
    at https://annuaire.example.org/_next/static/chunks/main-456.js:2:10
    at chrome-extension://abcdef/content.js:3:4`;

const FIREFOX_STACK = `renderSlots@https://annuaire.example.org/_next/static/chunks/app-123.js:1:2345
@https://annuaire.example.org/_next/static/chunks/main-456.js:2:10`;

describe("browser reports", () => {
	const report = {
		kind: "error",
		type: "TypeError",
		value: "Cannot read properties of undefined (reading 'slots')",
		stack: CHROME_STACK,
		path: "/fr/praticien/camille-exemple-19999990013",
	};

	it("accept the reporter's shape only, within its limits", () => {
		expect(parseBrowserReport(report)).toEqual(report);
		expect(parseBrowserReport({ ...report, kind: "log" })).toBeNull();
		expect(parseBrowserReport({ ...report, path: "https://elsewhere.example/" })).toBeNull();
		expect(parseBrowserReport({ ...report, value: "x".repeat(501) })).toBeNull();
		expect(parseBrowserReport({ ...report, stack: 42 })).toBeNull();
		expect(parseBrowserReport([report])).toBeNull();
		expect(parseBrowserReport(null)).toBeNull();
	});

	it("read Chrome's and Firefox's stacks, oldest frame first, other origins as external", () => {
		expect(parseStack(CHROME_STACK, ORIGIN)).toEqual([
			{ filename: "<external>", function: "?", lineno: 3, colno: 4, in_app: false },
			{
				filename: "/_next/static/chunks/main-456.js",
				function: "?",
				lineno: 2,
				colno: 10,
				in_app: true,
			},
			{
				filename: "/_next/static/chunks/app-123.js",
				function: "renderSlots",
				lineno: 1,
				colno: 2345,
				in_app: true,
			},
		]);
		expect(parseStack(FIREFOX_STACK, ORIGIN).map((frame) => frame.function)).toEqual([
			"?",
			"renderSlots",
		]);
	});

	it("name the browser and its major version only", () => {
		expect(
			browserOf(
				"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.86 Safari/537.36",
			),
		).toEqual({ name: "Chrome", version: "131" });
		expect(
			browserOf(
				"Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
			),
		).toEqual({ name: "Safari", version: "17" });
		expect(
			browserOf("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"),
		).toEqual({
			name: "Firefox",
			version: "133",
		});
		expect(browserOf(null)).toBeUndefined();
	});

	it("become a Sentry event, or nothing when none of the frames is ours", () => {
		const parsed = parseBrowserReport(report);
		if (!parsed) throw new Error("unreadable report");
		const config = { environment: "production", release: "0781a77" };
		const event = browserEvent(parsed, {
			origin: ORIGIN,
			userAgent: "Firefox/133.0",
			config,
			now: 1_000,
		});
		expect(event).toMatchObject({
			platform: "javascript",
			level: "error",
			timestamp: 1,
			release: "0781a77",
			environment: "production",
			request: { url: `${ORIGIN}${report.path}` },
			tags: { runtime: "browser", kind: "error" },
			contexts: { browser: { name: "Firefox", version: "133" } },
			exception: {
				values: [{ type: "TypeError", mechanism: { type: "onerror", handled: false } }],
			},
		});
		const foreign = { ...parsed, stack: "at chrome-extension://abc/x.js:1:1" };
		expect(browserEvent(foreign, { origin: ORIGIN, userAgent: null, config })).toBeNull();
		expect(
			browserEvent({ ...parsed, stack: "" }, { origin: ORIGIN, userAgent: null, config }),
		).toBeNull();
	});
});

describe("forwarding", () => {
	it("posts one envelope to the DSN's envelope endpoint, with the key in the URL", async () => {
		const fetch = vi.fn(async () => new Response(null, { status: 200 }));
		const ok = await forwardEvent(
			{ event_id: "0123456789abcdef0123456789abcdef", message: "SLOT_TAKEN" },
			"https://0123abcd@errors.example.org/3",
			{ fetch },
		);
		expect(ok).toBe(true);
		const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toMatch(
			/^https:\/\/errors\.example\.org\/api\/3\/envelope\/\?(?:.*&)?sentry_key=0123abcd/,
		);
		const [header, item, payload] = String(init.body).split("\n");
		expect(JSON.parse(header ?? "")).toMatchObject({
			event_id: "0123456789abcdef0123456789abcdef",
		});
		expect(JSON.parse(item ?? "")).toMatchObject({ type: "event" });
		expect(JSON.parse(payload ?? "")).toMatchObject({ message: "SLOT_TAKEN" });
	});

	it("says no, without throwing, when the DSN cannot be read or the server fails", async () => {
		const failing = vi.fn(async () => {
			throw new Error("ECONNREFUSED");
		});
		expect(await forwardEvent({}, "not a dsn")).toBe(false);
		expect(await forwardEvent({}, "https://k@errors.example.org/3", { fetch: failing })).toBe(
			false,
		);
	});
});

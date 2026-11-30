import { describe, expect, it, vi } from "vitest";
import { beaconToForward, sendToUmami, visitorNetwork } from "./audience";

const CONFIG = {
	url: "https://stats.example.org",
	websiteId: "4f2b8c1e-3a5d-4e6f-9a0b-1c2d3e4f5a6b",
};
const BROWSER =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const OPTIONS = { appUrl: "https://apercura.example", trustedProxies: 1 };

const headers = (extra: Record<string, string> = {}) =>
	new Headers({
		"sec-fetch-site": "same-origin",
		"user-agent": BROWSER,
		"x-forwarded-for": "203.0.113.57",
		...extra,
	});

describe("visitorNetwork", () => {
	it("truncates the address behind the trusted proxies, never the client-sent part", () => {
		expect(visitorNetwork(headers(), 1)).toBe("203.0.113.0");
		expect(visitorNetwork(headers({ "x-forwarded-for": "198.51.100.7, 203.0.113.57" }), 1)).toBe(
			"203.0.113.0",
		);
		expect(visitorNetwork(headers({ "x-forwarded-for": "2001:db8:1234:5678::1" }), 1)).toBe(
			"2001:db8:1234::",
		);
		expect(visitorNetwork(headers(), 0)).toBeNull();
	});
});

describe("beaconToForward", () => {
	it("forwards a page view as Umami expects it, with nothing more", () => {
		expect(
			beaconToForward(
				headers(),
				{
					p: "/fr/recherche?quoi=ivg&ou=paris",
					r: "https://www.google.com/search?q=ivg",
					s: "1280x720",
					l: "fr-FR",
				},
				CONFIG,
				OPTIONS,
			),
		).toEqual({
			type: "event",
			payload: {
				website: CONFIG.websiteId,
				hostname: "apercura.example",
				url: "/fr/recherche",
				title: "",
				referrer: "https://www.google.com",
				screen: "1280x720",
				language: "fr-FR",
				userAgent: BROWSER,
				ip: "203.0.113.0",
			},
		});
	});

	it("forwards an event with its allowed data only", () => {
		expect(
			beaconToForward(
				headers(),
				{ p: "/fr", e: "search", d: { who: true, where: true, quoi: "ivg" } },
				CONFIG,
				OPTIONS,
			)?.payload,
		).toMatchObject({ url: "/fr", name: "search", data: { who: true, where: true } });
	});

	it("drops opted-out browsers, bots, other sites and the practitioner space", () => {
		const page = { p: "/fr" };
		expect(beaconToForward(headers({ "sec-gpc": "1" }), page, CONFIG, OPTIONS)).toBeNull();
		expect(beaconToForward(headers({ dnt: "1" }), page, CONFIG, OPTIONS)).toBeNull();
		expect(
			beaconToForward(headers({ "user-agent": "Googlebot/2.1" }), page, CONFIG, OPTIONS),
		).toBeNull();
		expect(
			beaconToForward(headers({ "sec-fetch-site": "cross-site" }), page, CONFIG, OPTIONS),
		).toBeNull();
		expect(beaconToForward(headers(), { p: "/fr/pro/agenda" }, CONFIG, OPTIONS)).toBeNull();
		expect(beaconToForward(headers(), { p: "/fr/rdv" }, CONFIG, OPTIONS)).toBeNull();
	});

	it("caps one network's beacons", () => {
		const flood = headers({ "x-forwarded-for": "192.0.2.10" });
		const now = Date.UTC(2026, 10, 30, 12);
		let forwarded = 0;
		for (let index = 0; index < 700; index += 1) {
			if (beaconToForward(flood, { p: "/fr" }, CONFIG, { ...OPTIONS, nowMs: now })) forwarded += 1;
		}
		expect(forwarded).toBe(600);
	});
});

describe("sendToUmami", () => {
	it("posts to Umami's collection endpoint with the visitor's user agent", async () => {
		const fetchImpl = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
			async () => new Response("{}", { status: 200 }),
		);
		const payload = beaconToForward(headers(), { p: "/fr" }, CONFIG, OPTIONS);
		if (!payload) throw new Error("expected a payload");
		await expect(sendToUmami(CONFIG, payload, fetchImpl)).resolves.toBe(true);
		const [url, init] = fetchImpl.mock.calls[0] ?? [];
		expect(url).toBe("https://stats.example.org/api/send");
		expect(new Headers(init?.headers).get("user-agent")).toBe(BROWSER);
		expect(JSON.parse(String(init?.body))).toEqual(payload);
	});

	it("never throws when Umami is down", async () => {
		const payload = beaconToForward(headers(), { p: "/fr" }, CONFIG, OPTIONS);
		if (!payload) throw new Error("expected a payload");
		const failing = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => {
			throw new TypeError("fetch failed");
		});
		await expect(sendToUmami(CONFIG, payload, failing)).resolves.toBe(false);
	});
});

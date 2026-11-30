import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pending: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (task: () => unknown) => pending.push(task) }));

const { POST } = await import("./route");

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
	async () => new Response("{}", { status: 200 }),
);

const beacon = (body: unknown, headers: Record<string, string> = {}) =>
	new Request("https://apercura.example/api/pulse", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"sec-fetch-site": "same-origin",
			"user-agent":
				"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36",
			"x-forwarded-for": "203.0.113.57",
			...headers,
		},
		body: typeof body === "string" ? body : JSON.stringify(body),
	});

async function settle() {
	for (const task of pending.splice(0)) await task();
}

beforeEach(() => {
	vi.stubGlobal("fetch", fetchMock);
	vi.stubEnv("APP_URL", "https://apercura.example");
	vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	fetchMock.mockClear();
	pending.length = 0;
});

describe("POST /api/pulse", () => {
	it("forwards nothing while the measurement is off", async () => {
		vi.stubEnv("UMAMI_URL", "");
		vi.stubEnv("UMAMI_WEBSITE_ID", "");
		const response = await POST(beacon({ p: "/fr" }));
		await settle();
		expect(response.status).toBe(204);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	describe("with Umami configured", () => {
		beforeEach(() => {
			vi.stubEnv("UMAMI_URL", "http://umami:3000");
			vi.stubEnv("UMAMI_WEBSITE_ID", "4f2b8c1e-3a5d-4e6f-9a0b-1c2d3e4f5a6b");
		});

		it("forwards a filtered page view after answering, and sets no cookie", async () => {
			const response = await POST(beacon({ p: "/fr/recherche?quoi=ivg", l: "fr-FR" }));
			expect(response.status).toBe(204);
			expect(response.headers.get("set-cookie")).toBeNull();
			expect(fetchMock).not.toHaveBeenCalled();
			await settle();
			const [url, init] = fetchMock.mock.calls[0] ?? [];
			expect(url).toBe("http://umami:3000/api/send");
			const sent = JSON.parse(String(init?.body));
			expect(sent.payload).toMatchObject({ url: "/fr/recherche", ip: "203.0.113.0" });
			expect(String(init?.body)).not.toContain("ivg");
		});

		it("answers the same 204 to what it drops", async () => {
			for (const request of [
				beacon({ p: "/fr/pro/agenda" }),
				beacon({ p: "/fr" }, { "sec-gpc": "1" }),
				beacon("not json"),
				beacon({ p: "/fr", pad: "x".repeat(4_000) }),
			]) {
				const response = await POST(request);
				expect(response.status).toBe(204);
			}
			await settle();
			expect(fetchMock).not.toHaveBeenCalled();
		});
	});
});

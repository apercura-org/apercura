import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";
import { parseBrowserReport } from "@apercura/monitoring/relay";
import { describe, expect, it } from "vitest";
import { MONITORING_SCRIPT, MONITORING_SCRIPT_MIN } from "./monitoring-script";
import { THEME_SCRIPT } from "./theme";

type Listener = (event: Record<string, unknown>) => void;

/** Just enough of a browser for the reporter: listeners, a location and fetch. */
function fakePage(script: string, withFetch = true) {
	const listeners = new Map<string, Listener[]>();
	const posts: { url: string; init: Record<string, unknown> }[] = [];
	const fetch = (url: string, init: Record<string, unknown>) => {
		posts.push({ url, init });
		return Promise.resolve({});
	};
	const window = withFetch ? { fetch } : {};
	runInNewContext(script, {
		window,
		fetch,
		location: {
			pathname: "/fr/praticien/camille-exemple-19999990013",
			search: "?quoi=x",
			hash: "#t",
		},
		addEventListener: (type: string, listener: Listener) =>
			listeners.set(type, [...(listeners.get(type) ?? []), listener]),
	});
	const fire = (type: string, event: Record<string, unknown>) => {
		for (const listener of listeners.get(type) ?? []) listener(event);
	};
	const bodies = () => posts.map((post) => JSON.parse(String(post.init.body)));
	return { posts, fire, bodies };
}

const boom = () => {
	const error = new TypeError("Cannot read properties of undefined (reading 'slots')");
	error.stack = `TypeError: Cannot read properties of undefined (reading 'slots')
    at renderSlots (https://annuaire.example.org/_next/static/chunks/app-123.js:1:2345)`;
	return error;
};

for (const [name, script] of [
	["source", MONITORING_SCRIPT],
	["served", MONITORING_SCRIPT_MIN],
] as const) {
	describe(`the browser's error reporter (${name})`, () => {
		it("posts an uncaught error to our own route, without cookies, referrer, query or fragment", () => {
			const page = fakePage(script);
			page.fire("error", { error: boom(), message: "ignored", filename: "x" });
			expect(page.posts).toHaveLength(1);
			const [post] = page.posts;
			expect(post?.url).toBe("/api/monitoring/error");
			expect(post?.init).toMatchObject({
				method: "POST",
				keepalive: true,
				credentials: "omit",
				cache: "no-store",
				referrerPolicy: "no-referrer",
				headers: { "content-type": "application/json" },
			});
			const body = page.bodies()[0];
			expect(body).toEqual({
				kind: "error",
				type: "TypeError",
				value: "Cannot read properties of undefined (reading 'slots')",
				stack: boom().stack,
				path: "/fr/praticien/camille-exemple-19999990013",
			});
			// The payload is exactly what the route accepts.
			expect(parseBrowserReport(body)).toEqual(body);
		});

		it("posts unhandled rejections, whatever their reason", () => {
			const page = fakePage(script);
			page.fire("unhandledrejection", { reason: boom() });
			page.fire("unhandledrejection", { reason: "SLOT_TAKEN" });
			page.fire("unhandledrejection", { reason: undefined });
			expect(page.bodies().map((body) => [body.kind, body.type, body.value, body.stack])).toEqual([
				[
					"unhandledrejection",
					"TypeError",
					"Cannot read properties of undefined (reading 'slots')",
					boom().stack,
				],
				["unhandledrejection", "Error", "SLOT_TAKEN", ""],
				["unhandledrejection", "Error", "undefined", ""],
			]);
		});

		it("reads a script error without an Error object from its file and position", () => {
			const page = fakePage(script);
			page.fire("error", {
				message: "Uncaught SyntaxError",
				filename: "https://a.example/x.js",
				lineno: 3,
				colno: 7,
			});
			page.fire("error", { message: "Script error." });
			expect(page.bodies()).toEqual([
				expect.objectContaining({
					type: "Error",
					value: "Uncaught SyntaxError",
					stack: "at https://a.example/x.js:3:7",
				}),
			]);
		});

		it("cuts long messages and stacks to what the route accepts", () => {
			const page = fakePage(script);
			const error = new Error("x".repeat(2_000));
			error.stack = "y".repeat(10_000);
			page.fire("error", { error });
			const [body] = page.bodies();
			expect(body.value).toHaveLength(500);
			expect(body.stack).toHaveLength(4000);
			expect(parseBrowserReport(body)).not.toBeNull();
		});

		it("sends each distinct error once, five at most per page, and nothing without fetch", () => {
			const page = fakePage(script);
			for (let i = 0; i < 3; i += 1) page.fire("error", { error: boom() });
			for (let i = 0; i < 10; i += 1) page.fire("error", { error: new Error(`E_${i}`) });
			expect(page.posts).toHaveLength(5);
			const old = fakePage(script, false);
			old.fire("error", { error: boom() });
			expect(old.posts).toHaveLength(0);
		});
	});
}

describe("the reporter's weight", () => {
	it("adds a few hundred bytes to /theme.js, gzip (976 raw and 428 gzip when written)", () => {
		const added =
			gzipSync(THEME_SCRIPT + MONITORING_SCRIPT_MIN).length - gzipSync(THEME_SCRIPT).length;
		expect(MONITORING_SCRIPT_MIN.length).toBeLessThanOrEqual(1024);
		expect(added).toBeLessThanOrEqual(450);
	});
});

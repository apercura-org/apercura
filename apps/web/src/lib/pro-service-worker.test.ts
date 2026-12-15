import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { LOCALE_PREFIXES } from "~/i18n/locales";
import { routing } from "~/i18n/routing";
import { PRO_SERVICE_WORKER } from "./pro-service-worker";

const ORIGIN = "https://apercura.example";
type Listener = (event: object) => void;

/** Runs the worker as a browser would, with the pages already open. */
function worker(open: { url: string; focus: () => void }[] = []) {
	const listeners = new Map<string, Listener>();
	const showNotification = vi.fn(async () => {});
	const openWindow = vi.fn(async () => {});
	runInNewContext(PRO_SERVICE_WORKER, {
		URL,
		RegExp,
		self: {
			location: new URL("/pro-sw.js", ORIGIN),
			addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
			registration: { showNotification },
			clients: { matchAll: async () => open, openWindow },
		},
	});
	const dispatch = async (type: string, event: object) => {
		let done: Promise<unknown> = Promise.resolve();
		listeners.get(type)?.({
			...event,
			waitUntil: (promise: Promise<unknown>) => {
				done = promise;
			},
		});
		await done;
	};
	return { listeners, showNotification, openWindow, dispatch };
}

const click = (url: unknown) => ({ notification: { close: () => {}, data: { url } } });

describe("the practitioner space's service worker", () => {
	it("only listens to push messages and clicks: it never sees a page load", () => {
		expect([...worker().listeners.keys()]).toEqual(["push", "notificationclick"]);
	});

	it("shows what the server wrote", async () => {
		const { dispatch, showNotification } = worker();
		const message = {
			title: "New appointment",
			body: "On 12 January",
			lang: "en",
			tag: "id",
			url: "/fr-en/pro/agenda",
		};
		await dispatch("push", { data: { json: () => message } });
		expect(showNotification).toHaveBeenCalledWith("New appointment", {
			body: "On 12 January",
			lang: "en",
			tag: "id",
			icon: "/icon/192",
			data: { url: "/fr-en/pro/agenda" },
		});
	});

	it("still shows something for a message it cannot read", async () => {
		const { dispatch, showNotification } = worker();
		await dispatch("push", { data: null });
		expect(showNotification).toHaveBeenCalledWith(
			"Apercura",
			expect.objectContaining({ body: "" }),
		);
	});

	it("opens the page, in every locale", async () => {
		for (const locale of routing.locales) {
			const { dispatch, openWindow } = worker();
			const path = `${LOCALE_PREFIXES[locale]}/pro/agenda`;
			await dispatch("notificationclick", click(path));
			expect(openWindow, locale).toHaveBeenCalledWith(`${ORIGIN}${path}`);
		}
	});

	it("comes back to the page when it is already open", async () => {
		const focus = vi.fn();
		const { dispatch, openWindow } = worker([{ url: `${ORIGIN}/fr/pro/agenda`, focus }]);
		await dispatch("notificationclick", click("/fr/pro/agenda"));
		expect(focus).toHaveBeenCalled();
		expect(openWindow).not.toHaveBeenCalled();
	});

	it.each([
		"https://example.org/fr/pro/agenda",
		"//example.org/fr/pro/agenda",
		"javascript:alert(1)",
		"/fr/annuaire",
		"/fr/pro/../../api/health",
		undefined,
	])("never leaves the practitioner space: %s", async (url) => {
		const { dispatch, openWindow } = worker();
		await dispatch("notificationclick", click(url));
		expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/fr/pro/notifications`);
	});
});

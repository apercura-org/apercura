/** Where the practitioner space's service worker is served (src/app/pro-sw.js). */
export const PRO_SERVICE_WORKER_PATH = "/pro-sw.js";

/**
 * The only pages it is registered for: the practitioner space in French, whatever the language of
 * the page that turns notifications on, so that a browser has one registration and one
 * subscription. It never controls nor sees a public page.
 */
export const PRO_SERVICE_WORKER_SCOPE = "/fr/pro/";

/** Only a page of the practitioner space opens from a notification. */
const PRO_PAGE = "^/[a-z]{2}(-[a-z]{2})?/pro/";

/**
 * The service worker: shows a push message, and opens its page on a click. Nothing else: no
 * `fetch` handler and no cache, so it cannot change nor slow down any page, nor keep one. The
 * text comes written in the reader's language (server/notifications/push.ts).
 *
 * A browser requires every push to show something: a message it cannot read still shows the
 * site's name.
 */
export const PRO_SERVICE_WORKER = `"use strict";
self.addEventListener("push", (event) => {
	let message = {};
	try {
		message = event.data.json();
	} catch {}
	event.waitUntil(
		self.registration.showNotification(String(message.title || "Apercura"), {
			body: String(message.body || ""),
			lang: message.lang,
			tag: message.tag,
			icon: "/icon/192",
			data: { url: message.url },
		}),
	);
});
self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const origin = self.location.origin;
	let url = new URL("/fr/pro/notifications", origin);
	try {
		const asked = new URL(event.notification.data.url, origin);
		if (asked.origin === origin && new RegExp("${PRO_PAGE}").test(asked.pathname)) url = asked;
	} catch {}
	event.waitUntil(
		self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
			const open = windows.find((window) => window.url === url.href);
			return open ? open.focus() : self.clients.openWindow(url.href);
		}),
	);
});
`;

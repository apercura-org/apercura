/**
 * The browser's error reporter, a few hundred bytes appended to `/theme.js` when error
 * tracking is on (SENTRY_DSN set, SENTRY_BROWSER_ERRORS not `false`): no Sentry browser SDK,
 * which would weigh some 70 KB on every page. Plain ES5, loaded in <head> before the page's
 * own scripts, so it sees their errors too.
 *
 * On an uncaught error or an unhandled rejection it posts the error's kind, class, message
 * (500 characters at most), stack (4,000) and the page's path, never its query string or
 * fragment, to `/api/monitoring/error` on our own origin, without cookies or referrer; the
 * server scrubs and relays it (~/server/monitoring-relay.ts). Five reports per page at most,
 * each distinct one once. Any failure of its own is swallowed.
 */
export const MONITORING_SCRIPT = `(function () {
	var sent = 0, seen = {};
	function report(error, kind) {
		try {
			if (!window.fetch || sent > 4) return;
			var type = String((error && error.name) || "Error").slice(0, 100);
			var value = String(error && error.message !== undefined ? error.message : error).slice(0, 500);
			if (seen[type + value]) return;
			seen[type + value] = 1;
			sent++;
			fetch("/api/monitoring/error", {
				method: "POST",
				keepalive: true,
				credentials: "omit",
				cache: "no-store",
				referrerPolicy: "no-referrer",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					kind: kind,
					type: type,
					value: value,
					stack: String((error && error.stack) || "").slice(0, 4000),
					path: location.pathname.slice(0, 512)
				})
			})["catch"](function () {});
		} catch (ignored) {}
	}
	addEventListener("error", function (event) {
		if (event.error) report(event.error, "error");
		else if (event.message && event.filename)
			report({ message: event.message, stack: "at " + event.filename + ":" + event.lineno + ":" + event.colno }, "error");
	});
	addEventListener("unhandledrejection", function (event) {
		report(event.reason, "unhandledrejection");
	});
})();
`;

/** The reporter as served: whitespace and comments of the source above removed. */
export const MONITORING_SCRIPT_MIN = MONITORING_SCRIPT.replace(/\n\s*/g, "").replace(
	/\s*([{}()=,;:+|&<>!?])\s*/g,
	"$1",
);

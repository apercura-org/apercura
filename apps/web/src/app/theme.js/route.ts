import { monitoringConfig } from "@apercura/monitoring";
import { connection } from "next/server";
import { MONITORING_SCRIPT_MIN } from "~/lib/monitoring-script";
import { THEME_SCRIPT } from "~/lib/theme";

/** The file's body, the same for the life of the process. */
let body: string | undefined;

/**
 * `/theme.js`: applies the stored colour theme before the first paint (~/lib/theme) and, when
 * error tracking is on, reports the page's uncaught errors (~/lib/monitoring-script.ts). It
 * reads nothing from the request, only the server's configuration at run time (SENTRY_DSN is
 * not known when the image is built): the same file for everyone, cached an hour by browsers
 * and shared caches (a change reaches every visitor within the hour).
 */
export async function GET() {
	await connection();
	body ??= THEME_SCRIPT + (monitoringConfig()?.browserErrors ? MONITORING_SCRIPT_MIN : "");
	return new Response(body, {
		headers: {
			"Content-Type": "text/javascript; charset=utf-8",
			"Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
		},
	});
}

import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PRO_SERVICE_WORKER } from "~/lib/pro-service-worker";
import { API_CONTENT_SECURITY_POLICY } from "~/lib/security-headers";
import { notificationsEnabled } from "~/server/notifications/config";

/**
 * `/pro-sw.js`: the service worker of the practitioner space's notifications
 * (~/lib/pro-service-worker), registered only by a click on `/pro/notifications`. Its address
 * never changes, so browsers check it for a new version; its policy lets it load nothing.
 */
export async function GET() {
	await connection();
	if (!notificationsEnabled()) notFound();
	return new Response(PRO_SERVICE_WORKER, {
		headers: {
			"Content-Type": "text/javascript; charset=utf-8",
			"Cache-Control": "no-cache",
			"Content-Security-Policy": API_CONTENT_SECURITY_POLICY,
			"X-Robots-Tag": "noindex",
		},
	});
}

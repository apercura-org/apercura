/**
 * Stops the notification emails of one topic, from the signed link each of them carries. Only a
 * POST acts: a mail client's one-click button (RFC 8058, no cookie, no page) or the button of
 * `/pro/notifications/desabonnement`. A GET, which mail scanners send to every link they see,
 * leads to that page and changes nothing.
 */
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { toLocale } from "~/i18n/locales";
import { siteOrigin } from "~/lib/site-url";
import { getDb } from "~/server/db";
import { notificationsEnabled } from "~/server/notifications/config";
import { unsubscribePage } from "~/server/notifications/links";
import { messageLocale } from "~/server/notifications/text";
import { readUnsubscribeToken, stopTopicEmails } from "~/server/notifications/unsubscribe";

const PRIVATE_HEADERS = {
	"Cache-Control": "private, no-store",
	"Referrer-Policy": "no-referrer",
	"X-Robots-Tag": "noindex, nofollow",
};

function toPage(params: URLSearchParams): Response {
	const locale = messageLocale(toLocale(params.get("locale")));
	const page = unsubscribePage(locale, params.get("token") ?? "");
	return new Response(null, {
		status: 303,
		headers: { ...PRIVATE_HEADERS, Location: `${siteOrigin()}${page}` },
	});
}

export async function GET(request: Request): Promise<Response> {
	await connection();
	if (!notificationsEnabled()) notFound();
	return toPage(new URL(request.url).searchParams);
}

export async function POST(request: Request): Promise<Response> {
	if (!notificationsEnabled()) notFound();
	const params = new URL(request.url).searchParams;
	const target = readUnsubscribeToken(params.get("token") ?? "");
	if (target) await stopTopicEmails(getDb(), target);
	const form = await request.formData().catch(() => null);
	if (form?.get("List-Unsubscribe") !== "One-Click") return toPage(params);
	return new Response(null, { status: target ? 200 : 400, headers: PRIVATE_HEADERS });
}

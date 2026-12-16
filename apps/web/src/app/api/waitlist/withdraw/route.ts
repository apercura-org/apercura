/**
 * Takes someone off a waiting list, from the signed link each of its emails carries. Only a POST
 * acts: a mail client's one-click button (RFC 8058, no cookie, no page) or the button of
 * `/rdv/liste-attente`. A GET, which mail scanners send to every link they see, leads to that page
 * and changes nothing.
 */
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { toLocale } from "~/i18n/locales";
import { siteOrigin } from "~/lib/site-url";
import { waitlistEnabled } from "~/server/booking/config";
import { waitlistWithdrawalPage } from "~/server/booking/format";
import { readWithdrawalToken, withdraw } from "~/server/booking/waitlist/withdraw";
import { getDb } from "~/server/db";

const PRIVATE_HEADERS = {
	"Cache-Control": "private, no-store",
	"Referrer-Policy": "no-referrer",
	"X-Robots-Tag": "noindex, nofollow",
};

function toPage(params: URLSearchParams): Response {
	const page = waitlistWithdrawalPage(toLocale(params.get("locale")), params.get("token") ?? "");
	return new Response(null, {
		status: 303,
		headers: { ...PRIVATE_HEADERS, Location: `${siteOrigin()}${page}` },
	});
}

export async function GET(request: Request): Promise<Response> {
	await connection();
	if (!waitlistEnabled()) notFound();
	return toPage(new URL(request.url).searchParams);
}

export async function POST(request: Request): Promise<Response> {
	if (!waitlistEnabled()) notFound();
	const params = new URL(request.url).searchParams;
	const entryId = readWithdrawalToken(params.get("token") ?? "");
	if (entryId) await withdraw(getDb(), entryId, Date.now());
	const form = await request.formData().catch(() => null);
	if (form?.get("List-Unsubscribe") !== "One-Click") return toPage(params);
	return new Response(null, { status: entryId ? 200 : 400, headers: PRIVATE_HEADERS });
}

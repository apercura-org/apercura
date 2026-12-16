/**
 * Confirms, changes or stops what an address asked about new patients, from the signed link of its
 * messages. Only a POST acts: a button of `/alerte-nouveaux-patients/gerer`, or a mail client's
 * one-click button (RFC 8058, no cookie, no page), which stops everything. A GET, which mail scanners
 * send to every link they see, leads to that page and changes nothing.
 */
import { NEW_PATIENT_ALERT_RADII } from "@apercura/core/new-patient-alerts";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { toLocale } from "~/i18n/locales";
import { siteOrigin } from "~/lib/site-url";
import { getDb } from "~/server/db";
import { readAlertToken } from "~/server/new-patient-alerts/address";
import { newPatientAlertsEnabled } from "~/server/new-patient-alerts/config";
import { alertsPage } from "~/server/new-patient-alerts/links";
import { changeAlert } from "~/server/new-patient-alerts/service";

const PRIVATE_HEADERS = {
	"Cache-Control": "private, no-store",
	"Referrer-Policy": "no-referrer",
	"X-Robots-Tag": "noindex, nofollow",
};

const changeSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.enum(["confirm", "renew", "stop"]), alertId: z.uuid() }),
	z.object({
		kind: z.literal("radius"),
		alertId: z.uuid(),
		radiusKm: z.coerce.number().pipe(z.literal([...NEW_PATIENT_ALERT_RADII])),
	}),
	z.object({ kind: z.literal("stop_all") }),
]);

function toPage(params: URLSearchParams, done?: string): Response {
	const page = alertsPage(toLocale(params.get("locale")), params.get("token") ?? "", done);
	return new Response(null, {
		status: 303,
		headers: { ...PRIVATE_HEADERS, Location: `${siteOrigin()}${page}` },
	});
}

export async function GET(request: Request): Promise<Response> {
	await connection();
	if (!newPatientAlertsEnabled()) notFound();
	return toPage(new URL(request.url).searchParams);
}

export async function POST(request: Request): Promise<Response> {
	if (!newPatientAlertsEnabled()) notFound();
	const params = new URL(request.url).searchParams;
	const recipientId = readAlertToken(params.get("token") ?? "");
	const form = await request.formData().catch(() => null);
	if (form?.get("List-Unsubscribe") === "One-Click") {
		if (recipientId) await changeAlert(getDb(), recipientId, { kind: "stop_all" }, Date.now());
		return new Response(null, { status: recipientId ? 200 : 400, headers: PRIVATE_HEADERS });
	}
	const change = changeSchema.safeParse(form ? Object.fromEntries(form) : {});
	if (!recipientId || !change.success) return toPage(params);
	await changeAlert(getDb(), recipientId, change.data, Date.now());
	return toPage(params, change.data.kind);
}

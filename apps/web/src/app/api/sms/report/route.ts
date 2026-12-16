/**
 * Delivery reports of the text messages (docs/sms.md): whether a reminder arrived. The provider
 * this server is set up with reads them, and refuses one it cannot check: a signature for the
 * gateway (POST), a key in the address for OVHcloud, which documents no signature.
 * An accepted report answers 200 even when it changes nothing: providers repeat the others.
 */
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "~/server/db";
import { readBodyCapped, tooLarge } from "~/server/http/body";
import { SMS_LIMITS, smsEnabled } from "~/server/sms/config";
import { configuredProvider } from "~/server/sms/provider";
import { applyReport } from "~/server/sms/report";

const PRIVATE_HEADERS = {
	"Cache-Control": "private, no-store",
	"X-Robots-Tag": "noindex, nofollow",
};

const answer = (body: Record<string, unknown>, status = 200) =>
	Response.json(body, { status, headers: PRIVATE_HEADERS });

async function receive(request: Request): Promise<Response> {
	const provider = smsEnabled() ? configuredProvider() : null;
	if (!provider) notFound();
	const bytes = await readBodyCapped(request, SMS_LIMITS.reportMaxBytes);
	if (!bytes) return tooLarge();
	const nowMs = Date.now();
	const reading = provider.readReport(
		{
			method: request.method,
			query: new URL(request.url).searchParams,
			headers: request.headers,
			body: new TextDecoder().decode(bytes),
		},
		nowMs,
	);
	switch (reading.kind) {
		case "unsigned":
			return answer({ error: "invalid signature" }, 401);
		case "invalid":
			return answer({ error: "invalid report" }, 400);
		case "pending":
			return answer({ received: true });
		case "report":
			await applyReport(getDb(), provider.name, reading.report, nowMs);
			return answer({ received: true });
	}
}

export async function GET(request: Request): Promise<Response> {
	await connection();
	return receive(request);
}

export function POST(request: Request): Promise<Response> {
	return receive(request);
}

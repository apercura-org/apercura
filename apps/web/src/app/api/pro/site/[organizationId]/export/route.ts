import { connection } from "next/server";
import { API_CONTENT_SECURITY_POLICY } from "~/lib/security-headers";
import { getDb } from "~/server/db";
import { practiceSiteArchive } from "~/server/practice-site/files";
import { requireOwnSite } from "~/server/practice-site/own";
import { consumeRateLimit } from "~/server/rate-limit";

/** An export reads the photo and builds the whole archive in memory. */
const EXPORT_RATE_LIMIT = { max: 10, windowSeconds: 3600 };

/** Downloads the owner's site as files to host anywhere (`.zip`), published or not. */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/api/pro/site/[organizationId]/export">,
) {
	await connection();
	const { organizationId } = await params;
	const own = await requireOwnSite(request, organizationId);
	if ("response" in own) return own.response;
	const { slug, legalConfirmed } = own.site.settings;
	// The legal notice goes with the files: nobody publishes one they did not confirm.
	if (!legalConfirmed) return Response.json({ error: "LEGAL_REQUIRED" }, { status: 409 });
	if (!(await consumeRateLimit(getDb(), `practice-site-export:${own.userId}`, EXPORT_RATE_LIMIT))) {
		return Response.json({ error: "TOO_MANY_REQUESTS" }, { status: 429 });
	}
	return new Response(await practiceSiteArchive(own.site), {
		headers: {
			"Content-Type": "application/zip",
			"Content-Disposition": `attachment; filename="site-${slug}.zip"`,
			"Cache-Control": "no-store, private",
			"Content-Security-Policy": API_CONTENT_SECURITY_POLICY,
			"Cross-Origin-Resource-Policy": "same-origin",
		},
	});
}

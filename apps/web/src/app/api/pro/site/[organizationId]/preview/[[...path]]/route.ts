import { connection } from "next/server";
import { practiceSiteUrl } from "~/server/practice-site/config";
import { practiceSiteFile, practiceSiteNotFound } from "~/server/practice-site/files";
import { requireOwnSite } from "~/server/practice-site/own";
import { practiceSitePath } from "~/server/practice-site/paths";

/**
 * The owner's site as saved, published or not, exactly as its visitors will read it, with a line
 * that says so. Never indexed nor stored by a shared cache.
 */
export async function GET(
	request: Request,
	{ params }: RouteContext<"/api/pro/site/[organizationId]/preview/[[...path]]">,
) {
	await connection();
	const { organizationId, path } = await params;
	const own = await requireOwnSite(request, organizationId);
	if ("response" in own) return own.response;
	const file = practiceSitePath(path);
	if (file === null) return practiceSiteNotFound();
	return practiceSiteFile(own.site, file, {
		base: `/api/pro/site/${encodeURIComponent(organizationId)}/preview`,
		canonical: null,
		url: practiceSiteUrl(own.site.settings.slug),
		preview: true,
	});
}

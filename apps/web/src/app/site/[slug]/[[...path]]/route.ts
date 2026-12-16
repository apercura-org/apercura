import { practiceSiteHost } from "@apercura/core/practice-site";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requestHost } from "~/lib/request-host";
import {
	practiceSiteDomain,
	practiceSitesEnabled,
	practiceSiteUrl,
} from "~/server/practice-site/config";
import { practiceSiteFile, practiceSiteNotFound } from "~/server/practice-site/files";
import { practiceSitePath, practiceSiteSlugOf } from "~/server/practice-site/paths";
import { publishedPracticeSite } from "~/server/practice-site/read";

/**
 * A practitioner's own web site (docs/public-site.md, "Practice sites"): its home, its legal
 * notice, its stylesheet, photo and fonts, and nothing else. At `/site/{address}` on the app's
 * host, never indexed, or at the root of the site's own host, which the proxy rewrites here.
 *
 * Read for each request, so the site is gone with the first visit after its owner, or the end of
 * their claim, takes it down. No cookie is read nor set.
 */
export async function GET(request: Request, { params }: RouteContext<"/site/[slug]/[[...path]]">) {
	await connection();
	if (!practiceSitesEnabled()) notFound();
	const { slug: requested, path } = await params;
	const slug = practiceSiteSlugOf(requested);
	const file = practiceSitePath(path);
	if (slug === null || file === null) return practiceSiteNotFound();
	const site = await publishedPracticeSite(slug);
	if (!site) return practiceSiteNotFound();

	const host = practiceSiteHost(requestHost(request.headers), practiceSiteDomain());
	const ownHost = host !== null && host !== "unknown" && host.slug === slug;
	const url = practiceSiteUrl(slug);
	return practiceSiteFile(site, file, {
		base: ownHost ? "" : `/site/${slug}`,
		canonical: ownHost ? url : null,
		url,
	});
}

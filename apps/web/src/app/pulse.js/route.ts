import { audienceConfig, audienceScript } from "~/lib/audience";

/**
 * `/pulse.js`: the audience tracker (~/lib/audience). It reads nothing from the request, so it is
 * prerendered at build time, like the pages that load it: with the measurement off at build
 * (UMAMI_URL or UMAMI_WEBSITE_ID unset) it is a 404 and no page refers to it. Cached a day by
 * browsers and shared caches.
 */
export function GET() {
	if (!audienceConfig()) {
		return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
	}
	return new Response(audienceScript(), {
		headers: {
			"Content-Type": "text/javascript; charset=utf-8",
			"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
		},
	});
}

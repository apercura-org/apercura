import { after } from "next/server";
import { audienceConfig } from "~/lib/audience";
import { beaconToForward, MAX_BEACON_BYTES, sendToUmami } from "~/server/audience";
import { readBodyCapped } from "~/server/http/body";

/**
 * The audience beacon of `/pulse.js` (~/lib/audience): filters a page view or an event and
 * forwards what is left to Umami, after the response. The answer is the same empty 204 whatever
 * happens, measured or not, so it tells nothing; no cookie is read or set. With the measurement
 * off (UMAMI_URL or UMAMI_WEBSITE_ID unset) nothing leaves this server.
 */
export async function POST(request: Request) {
	const config = audienceConfig();
	if (config) {
		const bytes = await readBodyCapped(request, MAX_BEACON_BYTES);
		let body: unknown = null;
		try {
			body = bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
		} catch {
			body = null;
		}
		const payload = beaconToForward(request.headers, body, config, {
			appUrl: process.env.APP_URL,
			trustedProxies: process.env.TRUSTED_PROXY_COUNT,
		});
		if (payload) after(() => sendToUmami(config, payload));
	}
	return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

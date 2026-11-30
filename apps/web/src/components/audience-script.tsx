import { AUDIENCE_SCRIPT_PATH, audienceConfig } from "~/lib/audience";

/**
 * The audience tracker (~/lib/audience), when the measurement is on; nothing otherwise, so a
 * deployment without Umami loads no script and sends no request. Async: React hoists it into
 * <head>, it never delays the page, and it runs where React inserts it itself (a 404 rendered
 * from the page's data). A same-origin file, allowed by `script-src 'self'` under both
 * policies: the static pages carry no nonce to give it, and the pages that have one (the
 * practitioner space, the appointment page) are never measured.
 *
 * `notFound`: a 404 page's copy (`/pulse.js?e=404`), which also counts the `404` event.
 */
export function AudienceScript({ notFound = false }: { notFound?: boolean }) {
	if (!audienceConfig()) return null;
	return <script async src={notFound ? `${AUDIENCE_SCRIPT_PATH}?e=404` : AUDIENCE_SCRIPT_PATH} />;
}

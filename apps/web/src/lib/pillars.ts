/**
 * The five commitments printed on the home page, the same in every market: one deployment
 * serves them all, so each commitment holds for every market's pages.
 *
 * The hosting pillar is conditional: Apercura may only say health data is hosted
 * by an HDS-certified host when the deployment really is (`PUBLIC_HDS_HOST` set,
 * naming that host). Otherwise the pillar only promises application-level
 * encryption, of what is encrypted everywhere (claim documents, error reports, removal
 * requests) and of appointments where a market books, and names no host or place. No
 * variant ever says Apercura itself is HDS-certified.
 *
 * The "no tracking" pillar holds whatever the deployment turns on (#316): browsing and searching
 * set no cookie and need no account, every script is the site's own, and the audience measurement
 * (~/lib/audience), when on, stays cookieless, first-party and aggregate. `e2e/no-tracking.spec.ts`
 * checks it in the browser, with and without the measurement; the privacy pages say the same
 * (`Institutional.noTracking`, ~/lib/legal/markets/shared.ts).
 */
export type Pillar =
	| { key: "free" }
	| { key: "openSource" }
	| { key: "hostedInFrance"; host: string }
	| { key: "encrypted" }
	| { key: "noTracking" }
	| { key: "selfHostable" };

export function getPillars(hdsHost: string | null | undefined): Pillar[] {
	const host = hdsHost?.trim();
	return [
		{ key: "free" },
		{ key: "openSource" },
		host ? { key: "hostedInFrance", host } : { key: "encrypted" },
		{ key: "noTracking" },
		{ key: "selfHostable" },
	];
}

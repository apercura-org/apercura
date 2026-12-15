/**
 * Where a push message may be sent. An endpoint is a URL chosen by a browser, so by anyone who
 * can call the API: sent as it is, the server would request any address, its own network
 * included. Only the push services' own hosts are accepted, when the browser registers and again
 * before each message (the list may have shrunk since).
 */

/**
 * Hosts of the push services of the browsers people use: an exact host, or `*.` and a suffix.
 * PUSH_EXTRA_HOSTS adds to it (a browser with a service of its own, a self-hosted relay).
 */
export const PUSH_SERVICE_HOSTS = [
	// Firefox (Mozilla autopush).
	"updates.push.services.mozilla.com",
	// Chrome, Edge on Android, Opera, Samsung Internet, Brave (Firebase Cloud Messaging).
	"fcm.googleapis.com",
	// Safari, and every browser of iOS.
	"web.push.apple.com",
	"*.push.apple.com",
	// Edge on Windows (Windows Push Notification Services).
	"*.notify.windows.com",
] as const;

const MAX_ENDPOINT_LENGTH = 2_048;
/** A DNS name ending in letters: never an address, an unqualified name or a numeric form of one. */
const HOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/** Hosts added by PUSH_EXTRA_HOSTS (comma-separated), keeping only well-formed names. */
export function extraPushHosts(value: string | undefined = process.env.PUSH_EXTRA_HOSTS): string[] {
	return (value ?? "")
		.split(",")
		.map((host) => host.trim().toLowerCase())
		.filter(isPushHostPattern);
}

/** Whether a configured entry names a host, or the subdomains of one (`*.push.example.org`). */
export function isPushHostPattern(value: string): boolean {
	return HOST_NAME.test(value.startsWith("*.") ? value.slice(2) : value);
}

function hostMatches(host: string, pattern: string): boolean {
	return pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern;
}

/**
 * The endpoint as a URL when it may be requested, else null: `https:` on the default port, no
 * credentials, and a host of the list.
 */
export function allowedPushEndpoint(
	endpoint: string,
	extraHosts: readonly string[] = extraPushHosts(),
): URL | null {
	if (endpoint.length > MAX_ENDPOINT_LENGTH) return null;
	let url: URL;
	try {
		url = new URL(endpoint);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return null;
	if (!HOST_NAME.test(url.hostname)) return null;
	return [...PUSH_SERVICE_HOSTS, ...extraHosts].some((pattern) =>
		hostMatches(url.hostname, pattern),
	)
		? url
		: null;
}

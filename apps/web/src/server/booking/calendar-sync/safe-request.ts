/**
 * Every request to an external calendar goes through here. Its address was typed by someone, or
 * written in an answer of a server they chose: followed as it is, it would let them reach the
 * network this server is on (SSRF).
 *
 * - https only, with a valid certificate for the name;
 * - the name is resolved once, every address it has must be public, and the connection goes to
 *   that address (a second resolution could answer another one);
 * - each redirect goes through the same checks, three at most;
 * - the credentials are sent to the origin they were given for, and dropped for good by a
 *   redirect that leaves it;
 * - ten seconds and five megabytes at most, redirects included.
 */
import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { privateHostsAllowed, SYNC_LIMITS } from "./config";
import { CalendarSyncError } from "./errors";

type Subnet = [address: string, prefix: number];

const family = (address: string) => (address.includes(":") ? "ipv6" : "ipv4");

function blockList(subnets: readonly Subnet[]): BlockList {
	const list = new BlockList();
	for (const [address, prefix] of subnets) {
		list.addSubnet(address, prefix, family(address));
	}
	return list;
}

/** The only IPv6 space in public use: loopback, mapped IPv4, link-local, multicast… are outside. */
const PUBLIC_IPV6 = blockList([["2000::", 3]]);

/** Special-purpose ranges (IANA registries), and public addresses that only answer inside a cloud. */
const SPECIAL = blockList([
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
	// Azure's platform address (metadata, DHCP, DNS).
	["168.63.129.16", 32],
	// Teredo and the protocol assignments, documentation, and 6to4, which carries an IPv4 address.
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
	["3fff::", 20],
]);

/** What CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS opens: home and office networks, nothing else. */
const PRIVATE_IPV4 = blockList([
	["10.0.0.0", 8],
	["172.16.0.0", 12],
	["192.168.0.0", 16],
]);
const UNIQUE_LOCAL_IPV6 = blockList([["fc00::", 7]]);

/** Metadata services that sit in the unique-local space (AWS, Google Cloud). */
const PRIVATE_METADATA = blockList([
	["fd00:ec2::", 32],
	["fd20:ce::", 32],
]);

/** Whether the server may connect to an IP address. */
export function isAllowedAddress(address: string, allowPrivate = privateHostsAllowed()): boolean {
	const version = isIP(address);
	// A zone (`fe80::1%eth0`) only makes sense on this machine's own links.
	if (version === 0 || address.includes("%")) return false;
	const type = version === 6 ? "ipv6" : "ipv4";
	// One list per family: BlockList would read an IPv4 address mapped into IPv6 as the former.
	const privateHosts = version === 6 ? UNIQUE_LOCAL_IPV6 : PRIVATE_IPV4;
	if (allowPrivate && privateHosts.check(address, type)) {
		return !PRIVATE_METADATA.check(address, type);
	}
	return (type === "ipv4" || PUBLIC_IPV6.check(address, type)) && !SPECIAL.check(address, type);
}

/** The outside world as this module sees it; the tests replace it, nothing else does. */
export interface Network {
	resolve: (host: string) => Promise<string[]>;
	isAllowed: (address: string) => boolean;
	/** Certificate authority to trust instead of the system's. */
	ca?: string;
}

const internet: Network = {
	resolve: async (host) => (await lookup(host, { all: true })).map((entry) => entry.address),
	isAllowed: (address) => isAllowedAddress(address),
};

let current = internet;

/** Replaces the network for the whole process (tests); `undefined` restores it. */
export function configureNetwork(network: Network | undefined) {
	current = network ?? internet;
}

export interface Credentials {
	username: string;
	password: string;
}

export interface SafeRequest {
	url: string;
	method?: "GET" | "PROPFIND" | "REPORT" | "PUT" | "DELETE";
	headers?: Record<string, string>;
	body?: string;
	/** Sent to the origin of `url` only. */
	credentials?: Credentials | undefined;
	/** Instant after which the caller has no use for the answer (epoch milliseconds). */
	deadlineMs?: number;
}

export interface SafeResponse {
	status: number;
	header: (name: string) => string | null;
	body: string;
	/** Address that answered, after the redirects. */
	url: string;
}

/** The address as it may be requested: https, without credentials of its own nor a fragment. */
export function parseAddress(value: string): URL {
	let url: URL;
	try {
		// `webcal:` is how calendar apps write the address of an iCalendar file.
		url = new URL(value.trim().replace(/^webcals?:/i, "https:"));
	} catch {
		throw new CalendarSyncError("SYNC_ADDRESS_REFUSED");
	}
	if (url.protocol !== "https:" || url.username || url.password) {
		throw new CalendarSyncError("SYNC_ADDRESS_REFUSED");
	}
	url.hash = "";
	return url;
}

export async function safeRequest(request: SafeRequest): Promise<SafeResponse> {
	const network = current;
	const method = request.method ?? "GET";
	const readOnly = method !== "PUT" && method !== "DELETE";
	const timeoutMs = Math.min(
		SYNC_LIMITS.requestTimeoutMs,
		(request.deadlineMs ?? Number.POSITIVE_INFINITY) - Date.now(),
	);
	if (timeoutMs <= 0) throw new CalendarSyncError("SYNC_UNREACHABLE");
	const signal = AbortSignal.timeout(timeoutMs);

	let url = parseAddress(request.url);
	let credentials = request.credentials;
	for (let redirects = 0; ; redirects += 1) {
		const address = await publicAddress(url, network, signal);
		const response = await send(url, address, { ...request, method, credentials }, network, signal);
		const location = response.header("location");
		// What is written never follows a redirect: its content would go to an address nobody chose.
		if (!readOnly || response.status < 300 || response.status === 304 || response.status >= 400) {
			return response;
		}
		if (!location || redirects >= SYNC_LIMITS.maxRedirects) {
			throw new CalendarSyncError("SYNC_UNREACHABLE");
		}
		const next = parseAddress(new URL(location, url).href);
		if (next.origin !== url.origin) credentials = undefined;
		url = next;
	}
}

/** The address to connect to, once every address of the name is known to be allowed. */
async function publicAddress(url: URL, network: Network, signal: AbortSignal): Promise<string> {
	const host = url.hostname.replace(/^\[|\]$/g, "");
	let addresses: string[];
	if (isIP(host)) {
		addresses = [host];
	} else {
		try {
			addresses = await Promise.race([network.resolve(host), aborted(signal)]);
		} catch {
			throw new CalendarSyncError("SYNC_UNREACHABLE");
		}
	}
	// One private address among public ones is how a name is rebound: refuse the name.
	if (!addresses.every((address) => network.isAllowed(address))) {
		throw new CalendarSyncError("SYNC_ADDRESS_REFUSED");
	}
	// IPv4 first: many container networks have no IPv6 route.
	const address = addresses.find((candidate) => isIP(candidate) === 4) ?? addresses[0];
	if (!address) throw new CalendarSyncError("SYNC_UNREACHABLE");
	return address;
}

function aborted(signal: AbortSignal): Promise<never> {
	return new Promise((_, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
}

function send(
	url: URL,
	address: string,
	request: SafeRequest,
	network: Network,
	signal: AbortSignal,
): Promise<SafeResponse> {
	const host = url.hostname.replace(/^\[|\]$/g, "");
	const { credentials, body } = request;
	const headers: Record<string, string> = {
		...request.headers,
		host: url.host,
		"user-agent": "Apercura calendar sync",
		"accept-encoding": "identity",
		...(body === undefined ? {} : { "content-length": String(Buffer.byteLength(body)) }),
		...(credentials
			? {
					authorization: `Basic ${Buffer.from(
						`${credentials.username}:${credentials.password}`,
					).toString("base64")}`,
				}
			: {}),
	};
	return new Promise((resolve, reject) => {
		const fail = (error?: unknown) =>
			reject(
				error instanceof CalendarSyncError ? error : new CalendarSyncError("SYNC_UNREACHABLE"),
			);
		const outgoing = httpsRequest(
			{
				// The checked address, never the name: the certificate is verified against the name.
				host: address,
				port: url.port || 443,
				path: `${url.pathname}${url.search}`,
				method: request.method ?? "GET",
				headers,
				signal,
				agent: false,
				rejectUnauthorized: true,
				...(isIP(host) ? {} : { servername: host }),
				...(network.ca ? { ca: network.ca } : {}),
			},
			(incoming) => {
				readBody(incoming).then((text) => {
					resolve({
						status: incoming.statusCode ?? 0,
						header: (name) => {
							const value = incoming.headers[name];
							return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
						},
						body: text,
						url: url.href,
					});
				}, fail);
			},
		);
		outgoing.on("error", fail);
		outgoing.end(body);
	});
}

async function readBody(incoming: IncomingMessage): Promise<string> {
	const tooLarge = () => {
		incoming.destroy();
		return new CalendarSyncError("SYNC_TOO_LARGE");
	};
	if (Number(incoming.headers["content-length"] ?? 0) > SYNC_LIMITS.maxBytes) throw tooLarge();
	const encoding = incoming.headers["content-encoding"];
	if (encoding && encoding !== "identity") {
		// Nobody asked for it, and a small compressed body can hold a huge one.
		incoming.destroy();
		throw new CalendarSyncError("SYNC_UNREACHABLE");
	}
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of incoming as AsyncIterable<Buffer>) {
		size += chunk.length;
		if (size > SYNC_LIMITS.maxBytes) throw tooLarge();
		chunks.push(chunk);
	}
	return new TextDecoder().decode(Buffer.concat(chunks));
}

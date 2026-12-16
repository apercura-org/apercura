/**
 * Calendar servers for the tests, in this process and over real TLS: a plain https server, and a
 * synthetic CalDAV account on top of it. Their names only exist in the `network` they come with,
 * which `configureNetwork` gives to the code under test.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { createServer, type Server } from "node:https";
import { type AddressInfo, isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Network } from "~/server/booking/calendar-sync/safe-request";

export interface TestRequest {
	method: string;
	/** Host and path, as the server received them. */
	url: string;
	path: string;
	headers: IncomingMessage["headers"];
	body: string;
}

export interface TestAnswer {
	status: number;
	headers?: Record<string, string>;
	body?: string | Buffer;
}

export interface TestServer {
	requests: TestRequest[];
	origin: (name: string) => string;
	/** Resolves `names` to this server, `private.test` to a private address, nothing else. */
	network: Network;
	close: () => Promise<void>;
}

/** A certificate for the names, made for this run: no key is kept in the repository. */
function certificate(names: readonly string[]) {
	const folder = mkdtempSync(join(tmpdir(), "apercura-tls-"));
	try {
		const key = join(folder, "key.pem");
		const cert = join(folder, "cert.pem");
		const subject = names.map((name) => `${isIP(name) ? "IP" : "DNS"}:${name}`).join(",");
		execFileSync(
			"openssl",
			[
				...["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"],
				...["-keyout", key, "-out", cert, "-days", "2", "-subj", `/CN=${names[0]}`],
				...["-addext", `subjectAltName=${subject}`],
			],
			{ stdio: "ignore" },
		);
		return { key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
	} finally {
		rmSync(folder, { recursive: true });
	}
}

/**
 * Starts an https server for `names`; a handler that answers nothing lets the request hang. One
 * name that is an IP address of this machine makes it listen there, for a server of the end-to-end
 * tests to reach.
 */
export async function httpsServer(
	names: readonly string[],
	handle: (request: TestRequest) => TestAnswer | undefined,
): Promise<TestServer> {
	const pem = certificate(names);
	const requests: TestRequest[] = [];
	const server: Server = createServer(pem, (incoming, outgoing) => {
		const chunks: Buffer[] = [];
		incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
		incoming.on("end", () => {
			const path = incoming.url ?? "/";
			const request: TestRequest = {
				method: incoming.method ?? "GET",
				url: `${incoming.headers.host}${path}`,
				path,
				headers: incoming.headers,
				body: Buffer.concat(chunks).toString(),
			};
			requests.push(request);
			const answer = handle(request);
			if (!answer) return;
			outgoing.writeHead(answer.status, answer.headers);
			outgoing.end(answer.body);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, names.find(isIP) ?? "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		requests,
		origin: (name) => `https://${name}:${port}`,
		network: {
			resolve: async (host) => {
				if (names.includes(host)) return ["127.0.0.1"];
				if (host === "private.test") return ["10.0.0.5"];
				throw new Error(`No such name: ${host}`);
			},
			isAllowed: (address) => address === "127.0.0.1",
			ca: pem.cert,
		},
		close: () =>
			new Promise((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			}),
	};
}

export interface DavCalendar {
	name: string;
	writable: boolean;
	/** iCalendar files by name. */
	events: Map<string, string>;
	/** Changes with each write; null for a server that gives none. */
	tag: number | null;
	/** Holds tasks only. */
	tasks?: boolean;
}

export interface DavServer extends TestServer {
	/** By path, e.g. `/dav/calendars/ada/work/`. */
	calendars: Map<string, DavCalendar>;
	/** What the next requests get instead of an answer. */
	outage: { status: number } | null;
	/** Address of the calendars as the account gives it. */
	home: string;
}

export const DAV_ACCOUNT = { username: "ada", password: "app-password-synthetic" };

const escapeXml = (value: string) =>
	value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One CalDAV account found the way RFC 6764 says, on `names[0]`. */
export async function davServer(names: readonly string[]): Promise<DavServer> {
	const calendars = new Map<string, DavCalendar>();
	const response = (href: string, properties: string, missing = "") =>
		`<d:response><d:href>${escapeXml(href)}</d:href><d:propstat><d:prop>${properties}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>${
			missing
				? `<d:propstat><d:prop>${missing}</d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>`
				: ""
		}</d:response>`;
	const multistatus = (...responses: string[]): TestAnswer => ({
		status: 207,
		headers: { "content-type": "application/xml; charset=utf-8" },
		body: `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/">${responses.join("")}</d:multistatus>`,
	});
	const described = (path: string, calendar: DavCalendar) =>
		response(
			path,
			`<d:resourcetype><d:collection/><cal:calendar/></d:resourcetype><d:displayname>${escapeXml(calendar.name)}</d:displayname><cal:supported-calendar-component-set><cal:comp name="${calendar.tasks ? "VTODO" : "VEVENT"}"/></cal:supported-calendar-component-set><d:current-user-privilege-set><d:privilege><d:read/></d:privilege>${calendar.writable ? "<d:privilege><d:write/></d:privilege>" : ""}</d:current-user-privilege-set>${calendar.tag === null ? "" : `<cs:getctag>tag-${calendar.tag}</cs:getctag>`}`,
		);

	const server = await httpsServer(names, ({ method, path, headers }) => {
		if (dav.outage) return { status: dav.outage.status };
		const expected = Buffer.from(`${DAV_ACCOUNT.username}:${DAV_ACCOUNT.password}`);
		if (headers.authorization !== `Basic ${expected.toString("base64")}`) {
			return { status: 401, headers: { "www-authenticate": 'Basic realm="Synthetic"' } };
		}
		if (path === "/.well-known/caldav") return { status: 301, headers: { location: "/dav/" } };
		if (method === "PROPFIND" && path === "/dav/") {
			return multistatus(
				response(
					path,
					"<d:current-user-principal><d:href>/dav/principals/ada/</d:href></d:current-user-principal><d:resourcetype><d:collection/></d:resourcetype>",
					"<cal:calendar-home-set/>",
				),
			);
		}
		if (method === "PROPFIND" && path === "/dav/principals/ada/") {
			return multistatus(
				response(
					path,
					`<cal:calendar-home-set><d:href>${dav.home}</d:href></cal:calendar-home-set>`,
				),
			);
		}
		if (method === "PROPFIND" && path === "/dav/calendars/ada/") {
			return multistatus(
				response(path, "<d:resourcetype><d:collection/></d:resourcetype>"),
				...[...calendars].map(([href, calendar]) => described(href, calendar)),
			);
		}
		const folder = path.slice(0, path.lastIndexOf("/") + 1);
		const file = path.slice(folder.length);
		const calendar = calendars.get(folder);
		if (!calendar) return { status: 404 };
		if (method === "PROPFIND") return multistatus(described(path, calendar));
		if (method === "REPORT") {
			return multistatus(
				...[...calendar.events].map(([name, ics]) =>
					response(
						`${folder}${name}`,
						`<d:getetag>"1"</d:getetag><cal:calendar-data>${escapeXml(ics)}</cal:calendar-data>`,
					),
				),
			);
		}
		if (!calendar.writable) return { status: 403 };
		if (calendar.tag !== null) calendar.tag += 1;
		if (method === "DELETE") return { status: calendar.events.delete(file) ? 204 : 404 };
		const body = server.requests.at(-1)?.body ?? "";
		const created = !calendar.events.has(file);
		calendar.events.set(file, body);
		return { status: created ? 201 : 204 };
	});
	const dav: DavServer = {
		...server,
		calendars,
		outage: null,
		home: "/dav/calendars/ada/",
	};
	return dav;
}

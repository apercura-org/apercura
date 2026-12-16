/**
 * CalDAV (RFC 4791), as little of it as busy times and appointments need: find the calendars of
 * an account (RFC 6764 and 5397), see whether they changed, read their events, write one event.
 *
 * The user name and the password only go to the server the practitioner typed. When that one
 * points elsewhere, the practitioner is shown the other address and decides
 * ({@link OtherAddressError}).
 */
import { createHash } from "node:crypto";
import { icsUtc } from "~/lib/ics";
import { busyTimes } from "./busy-times";
import { SYNC_LIMITS } from "./config";
import { CALDAV, childOf, childrenOf, DAV, type DavResource, hrefOf, multistatus } from "./dav-xml";
import { CalendarSyncError, OtherAddressError } from "./errors";
import { eventFile } from "./event";
import type { CalendarSecret, ExternalCalendar } from "./provider";
import { type Credentials, parseAddress, type SafeResponse, safeRequest } from "./safe-request";

type CaldavSecret = Extract<CalendarSecret, { provider: "caldav" }>;

export interface RemoteCalendar {
	url: string;
	name: string;
	writable: boolean;
}

const NAMESPACES =
	'xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:S="http://calendarserver.org/ns/"';
const CTAG = "{http://calendarserver.org/ns/}getctag";

const propfind = (...properties: string[]) =>
	`<?xml version="1.0" encoding="utf-8"?><D:propfind ${NAMESPACES}><D:prop>${properties
		.map((property) => `<${property}/>`)
		.join("")}</D:prop></D:propfind>`;

const LIST = propfind(
	"D:resourcetype",
	"D:displayname",
	"D:current-user-privilege-set",
	"C:supported-calendar-component-set",
);

/** The answers no request can do without. */
function assertAuthorized({ status }: SafeResponse) {
	if (status === 401 || status === 403) throw new CalendarSyncError("SYNC_AUTH_FAILED");
	if (status >= 500 || status === 429) throw new CalendarSyncError("SYNC_UNREACHABLE");
}

/** An address of an answer, on the same server or nowhere. */
function resolveHref(href: string, base: string): string {
	let url: URL;
	try {
		url = parseAddress(new URL(href, base).href);
	} catch {
		throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	}
	if (url.origin !== new URL(base).origin) throw new OtherAddressError(url.href);
	return url.href;
}

async function properties(
	url: string,
	body: string,
	depth: "0" | "1",
	credentials: Credentials,
	deadlineMs: number,
): Promise<{ url: string; resources: DavResource[] } | null> {
	const response = await safeRequest({
		url,
		method: "PROPFIND",
		headers: { "content-type": "application/xml; charset=utf-8", depth },
		body,
		credentials,
		deadlineMs,
	});
	if (new URL(response.url).origin !== new URL(url).origin) {
		const { origin, pathname } = new URL(response.url);
		throw new OtherAddressError(`${origin}${pathname}`);
	}
	assertAuthorized(response);
	return response.status === 207
		? { url: response.url, resources: multistatus(response.body) }
		: null;
}

/** The calendars of an account that hold events, found from the server's address alone. */
export async function discoverCalendars(
	account: Pick<CaldavSecret, "server" | "username" | "password">,
	deadlineMs: number,
): Promise<RemoteCalendar[]> {
	const find = (url: string, body: string, depth: "0" | "1" = "0") =>
		properties(url, body, depth, account, deadlineMs);
	const typed = parseAddress(account.server);
	const wellKnown = new URL("/.well-known/caldav", typed).href;
	const starts = typed.pathname === "/" ? [wellKnown, typed.href] : [typed.href, wellKnown];

	let listed: string[] = [];
	for (const start of starts) {
		const found = await find(
			start,
			propfind("D:current-user-principal", "C:calendar-home-set", "D:resourcetype"),
		);
		const own = found?.resources[0]?.properties;
		if (!found || !own) continue;
		let home = childOf(own, `${CALDAV}calendar-home-set`);
		let base = found.url;
		const principal = hrefOf(childOf(own, `${DAV}current-user-principal`));
		if (!home && principal) {
			const address = resolveHref(principal, base);
			const answer = await find(address, propfind("C:calendar-home-set"));
			home = childOf(answer?.resources[0]?.properties, `${CALDAV}calendar-home-set`);
			base = answer?.url ?? base;
		}
		listed = childrenOf(home, `${DAV}href`).map((href) => resolveHref(href.text.trim(), base));
		// The address of one calendar, on a server that does not say whose it is.
		if (listed.length === 0 && childOf(childOf(own, `${DAV}resourcetype`), `${CALDAV}calendar`)) {
			listed = [found.url];
		}
		if (listed.length > 0) break;
	}

	const calendars = new Map<string, RemoteCalendar>();
	for (const url of listed.slice(0, 5)) {
		const answer = await find(url, LIST, "1");
		for (const resource of answer?.resources ?? []) {
			const calendar = answer && asCalendar(resource, answer.url);
			if (calendar) calendars.set(calendar.url, calendar);
		}
	}
	if (calendars.size === 0) throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	return [...calendars.values()].slice(0, 100);
}

function asCalendar({ href, properties }: DavResource, base: string): RemoteCalendar | null {
	if (!childOf(childOf(properties, `${DAV}resourcetype`), `${CALDAV}calendar`)) return null;
	const components = childOf(properties, `${CALDAV}supported-calendar-component-set`);
	if (components && !components.children.some((child) => child.attributes.name === "VEVENT")) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(resolveHref(href, base));
	} catch {
		// A calendar shared from another server: this account's password has no business there.
		return null;
	}
	if (!url.pathname.endsWith("/")) url.pathname += "/";
	const name = childOf(properties, `${DAV}displayname`)?.text.trim();
	const privileges = childOf(properties, `${DAV}current-user-privilege-set`);
	const granted = privileges?.children.flatMap((privilege) =>
		privilege.children.map((child) => child.name),
	);
	return {
		url: url.href,
		name: (name || decodeURIComponentSafe(url.pathname)).slice(0, 200),
		writable:
			!granted ||
			["all", "write", "write-content", "bind"].some((right) => granted.includes(DAV + right)),
	};
}

function decodeURIComponentSafe(path: string): string {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}

/** The calendars chosen in an account: read together, written to one of them. */
export function caldavCalendar(secret: CaldavSecret): ExternalCalendar {
	const { write } = secret;
	const send = async (appointmentId: string, ics: string | null) => {
		const response = await safeRequest({
			url: new URL(`${appointmentId}.ics`, write ?? undefined).href,
			method: ics === null ? "DELETE" : "PUT",
			...(ics === null
				? {}
				: { body: ics, headers: { "content-type": "text/calendar; charset=utf-8" } }),
			credentials: secret,
		});
		assertAuthorized(response);
		const gone = ics === null && (response.status === 404 || response.status === 410);
		if ((response.status < 200 || response.status >= 300) && !gone) {
			throw new CalendarSyncError("SYNC_UNREACHABLE");
		}
	};
	return {
		read: async ({ window, knownTag, ownEvents, deadlineMs }) => {
			const calendars = secret.read.slice(0, SYNC_LIMITS.maxCollections);
			const tag = await changeTag(calendars, secret, deadlineMs);
			if (tag !== null && tag === knownTag) return null;
			const files: string[] = [];
			for (const calendar of calendars) {
				for (const file of await events(calendar, window, secret, deadlineMs)) files.push(file);
			}
			return { tag, busy: busyTimes(files, window, await ownEvents()) };
		},
		put: write ? (event) => send(event.appointmentId, eventFile(event)) : null,
		remove: write ? (appointmentId) => send(appointmentId, null) : null,
	};
}

/**
 * One hash for the tags of every calendar (`getctag`, or the sync token of RFC 6578), null when
 * one of them has none and has to be read each time.
 */
async function changeTag(
	calendars: readonly string[],
	credentials: Credentials,
	deadlineMs: number,
): Promise<string | null> {
	const hash = createHash("sha256");
	let complete = true;
	for (const calendar of calendars) {
		const answer = await properties(
			calendar,
			propfind("S:getctag", "D:sync-token"),
			"0",
			credentials,
			deadlineMs,
		);
		// Deleted, or no longer shared.
		if (!answer) throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
		const own = answer.resources[0]?.properties;
		const tag = (childOf(own, CTAG) ?? childOf(own, `${DAV}sync-token`))?.text.trim();
		if (!tag) complete = false;
		hash.update(JSON.stringify([calendar, tag]));
	}
	return complete ? hash.digest("base64url") : null;
}

/** The events of a calendar that touch the window, each with its whole series. */
async function events(
	calendar: string,
	window: { fromMs: number; untilMs: number },
	credentials: Credentials,
	deadlineMs: number,
): Promise<string[]> {
	const range = `start="${icsUtc(new Date(window.fromMs))}" end="${icsUtc(new Date(window.untilMs))}"`;
	const response = await safeRequest({
		url: calendar,
		method: "REPORT",
		headers: { "content-type": "application/xml; charset=utf-8", depth: "1" },
		body: `<?xml version="1.0" encoding="utf-8"?><C:calendar-query ${NAMESPACES}><D:prop><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range ${range}/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`,
		credentials,
		deadlineMs,
	});
	assertAuthorized(response);
	if (response.status !== 207) throw new CalendarSyncError("SYNC_NOT_A_CALENDAR");
	return multistatus(response.body).flatMap(({ properties: own }) => {
		const data = childOf(own, `${CALDAV}calendar-data`)?.text;
		return data?.trim() ? [data] : [];
	});
}

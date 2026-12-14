import "server-only";

import { headers } from "next/headers";

/*
 * The clock of the pharmacies on duty: what "on duty now" is read against, the window of the
 * slots a page reads and whether it is indexed. The real time, always, in production.
 *
 * The end-to-end tests read the synthetic rota of December 2026 (`etl:duty --as-of 2026-12-14`)
 * whatever the day they run: `DUTY_TEST_NOW` (an ISO instant, set on the test server only) pins
 * the clock there, and, while it is set, a request may move it with the `x-apercura-duty-now`
 * header (a time inside a duty, one outside). Without `DUTY_TEST_NOW` the header is ignored.
 */

/** The request header that moves the test clock (`DUTY_TEST_NOW` must be set). */
export const DUTY_NOW_HEADER = "x-apercura-duty-now";

function pinned(): number | null {
	const value = process.env.DUTY_TEST_NOW;
	if (!value) return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The current instant where no request is at hand (a cached function, the proxy's search
 * redirect, a sitemap): the real time, or the pinned test time.
 */
export function dutyClockNow(): number {
	return pinned() ?? Date.now();
}

/**
 * The current instant of a request rendered for each visitor (the pages of on-duty pharmacies):
 * the real time, or on the test server the pinned time, moved by the request's header.
 */
export async function dutyRequestNow(): Promise<number> {
	return dutyNowOf(await headers());
}

/**
 * `dutyRequestNow` for a request whose headers are at hand (the MCP server's route handler): the
 * real time, or on the test server the pinned time, moved by the request's header.
 */
export function dutyNowOf(requestHeaders: Pick<Headers, "get">): number {
	const base = pinned();
	if (base === null) return Date.now();
	const header = requestHeaders.get(DUTY_NOW_HEADER);
	const moved = header ? Date.parse(header) : Number.NaN;
	return Number.isFinite(moved) ? moved : base;
}

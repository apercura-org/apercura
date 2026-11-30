import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Durations of the search's lookups, for a `Server-Timing` header (#255): what an unknown place
 * costs can be read from outside, on production, with a browser's network panel or `curl -I`.
 *
 * Only fixed names and durations leave: never the text searched, a place or an id.
 */
export type TimingName =
	/** The places of a name in one market (`matchPlaces`, by name). */
	| "places"
	/** The places of a postcode in one market (`placesByPostcode`). */
	| "postcode"
	/** The places of a name in the other markets (`matchPlacesAcross`). */
	| "across"
	/** The suggestions for a place (`suggestPlaces`). */
	| "suggest"
	/** The listing page of a place, or its department's. */
	| "listing"
	/** The whole decision of the proxy: a redirect, or the page. */
	| "redirect";

type Entry = { ms: number; count: number };

const timings = new AsyncLocalStorage<Map<TimingName, Entry>>();

/** Runs `work`, adding its duration under `name` when the timings of a response are collected. */
export async function timed<T>(name: TimingName, work: () => Promise<T>): Promise<T> {
	const entries = timings.getStore();
	if (!entries) return work();
	const started = performance.now();
	try {
		return await work();
	} finally {
		const entry = entries.get(name) ?? { ms: 0, count: 0 };
		entry.ms += performance.now() - started;
		entry.count += 1;
		entries.set(name, entry);
	}
}

/**
 * Runs `work` collecting the durations `timed` records inside it, and returns them as the value
 * of a `Server-Timing` header (`across;dur=1.8;desc="1"`, the description counting the runs).
 */
export async function withServerTiming<T>(
	work: () => Promise<T>,
): Promise<{ value: T; serverTiming: string }> {
	const entries = new Map<TimingName, Entry>();
	const value = await timings.run(entries, work);
	return { value, serverTiming: serverTimingOf(entries) };
}

/** The header's value for some durations, in the order they were first recorded. */
export function serverTimingOf(entries: ReadonlyMap<TimingName, Entry>): string {
	return [...entries]
		.map(([name, { ms, count }]) => `${name};dur=${ms.toFixed(1)};desc="${count}"`)
		.join(", ");
}

/**
 * The outbox drain's hand-off to the cache warm-up, without a database: a fake `sql` tag
 * answers the drain's queries and records them.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "../src/lib/db";
import { drainOutbox, requestWarmRestart } from "../src/outbox";

function fakeSql(tags: string[], options: { warmupFails?: boolean } = {}) {
	const queries: string[] = [];
	let pending = tags.map((tag, index) => ({ id: index + 1, tag }));
	const tag = (strings: TemplateStringsArray, ...values: unknown[]) => {
		const text = strings.join("?").replace(/\s+/g, " ").trim();
		queries.push(text);
		if (text.startsWith("SELECT count(*)"))
			return Promise.resolve([
				{
					pending: pending.length,
					changed: pending.filter((row) => row.tag !== "registry" && !row.tag.startsWith("duty:"))
						.length,
				},
			]);
		if (text.startsWith("SELECT id, tag")) {
			const after = values[0] as number;
			return Promise.resolve(pending.filter((row) => row.id > after).slice(0, 100));
		}
		if (text.startsWith("DELETE FROM directory.invalidation_outbox WHERE id")) {
			const ids = values[0] as number[];
			pending = pending.filter((row) => !ids.includes(row.id));
			return Promise.resolve([]);
		}
		if (text.startsWith("UPDATE directory.cache_warmup") && options.warmupFails) {
			return Promise.reject(new Error('relation "directory.cache_warmup" does not exist'));
		}
		return Promise.resolve([]);
	};
	return { sql: tag as unknown as Sql, queries };
}

const restartQuery = "UPDATE directory.cache_warmup SET restart_requested_at = now() WHERE id = 1";

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("outbox drain and cache warm-up", () => {
	it("asks the warm-up to start over once the tags reached the app", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(null, { status: 200 })),
		);
		const { sql, queries } = fakeSql(["practitioner:1", "listing:medecin-generaliste:fr"]);
		const result = await drainOutbox(sql, { appUrl: "http://app:3000", secret: "s".repeat(32) });
		expect(result).toMatchObject({ status: "done", sent: 2 });
		expect(queries.at(-1)).toBe(restartQuery);
		// The market and hub tags, then the sitemaps' tag, join the others before anything is
		// sent (the fake database leaves them out).
		const scope = queries.findIndex((query) => query.startsWith("WITH pending AS"));
		const sitemap = queries.findIndex((query) =>
			/^INSERT INTO directory\.invalidation_outbox \(tag\) SELECT \?::text WHERE EXISTS/.test(
				query,
			),
		);
		const firstSend = queries.findIndex((query) => query.startsWith("SELECT id, tag"));
		expect(scope).toBeGreaterThanOrEqual(0);
		expect(scope).toBeLessThan(sitemap);
		expect(sitemap).toBeLessThan(firstSend);
	});

	it("derives no market or hub tag from an empty outbox", async () => {
		const { sql, queries } = fakeSql([]);
		await drainOutbox(sql, { appUrl: "http://app:3000", secret: "s".repeat(32) });
		expect(queries.some((query) => query.startsWith("WITH pending AS"))).toBe(false);
	});

	it("sends a date-only invalidation without restarting the warm-up", async () => {
		const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		const { sql, queries } = fakeSql(["registry"]);
		expect(await drainOutbox(sql, { appUrl: "http://app:3000", secret: "s" })).toMatchObject({
			status: "done",
			sent: 1,
		});
		expect(queries).not.toContain(restartQuery);
		expect(queries.some((query) => query.startsWith("WITH pending AS"))).toBe(false);
	});

	it("sends the on-duty pharmacies' tags as no change of the directory", async () => {
		const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		const { sql, queries } = fakeSql(["duty:cy", "duty:cy:12", "registry"]);
		expect(await drainOutbox(sql, { appUrl: "http://app:3000", secret: "s" })).toMatchObject({
			status: "done",
			sent: 3,
		});
		// No restart of the warm-up and no market or hub tags derived: nothing a page shows changed.
		expect(queries).not.toContain(restartQuery);
		expect(queries.some((query) => query.startsWith("WITH pending AS"))).toBe(false);
	});

	it("leaves the warm-up alone when nothing was sent", async () => {
		const { sql, queries } = fakeSql([]);
		expect(await drainOutbox(sql, { appUrl: "http://app:3000", secret: "s" })).toMatchObject({
			status: "done",
			sent: 0,
		});
		const unsent = fakeSql(["practitioner:1"]);
		expect(await drainOutbox(unsent.sql, { appUrl: null, secret: null })).toMatchObject({
			status: "skipped",
		});
		expect([...queries, ...unsent.queries]).not.toContain(restartQuery);
	});

	it("never fails the import when the warm-up table is missing", async () => {
		const { sql } = fakeSql([], { warmupFails: true });
		const log = vi.fn();
		await expect(requestWarmRestart(sql, log)).resolves.toBeUndefined();
		expect(log).toHaveBeenCalledWith(expect.stringContaining("not requested"));
	});
});

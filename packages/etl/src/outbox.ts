/**
 * Drains `directory.invalidation_outbox` after the import commits: signed POSTs
 * to the web app's `/api/revalidate`, at most 100 tags per request, retried.
 * When the app is unreachable the rows stay for the next run (or the next
 * drain). Above 20,000 tags, coarse tags (`practitioner:*`…) replace them.
 * Any change also sends the sitemaps' tag (`sitemap`): they list what is
 * indexable, and a precise tag (`practitioner:12`) never reaches them.
 * For the same reason the views that sum up a market or a place (the home's
 * figures, the directory index, a place hub) get tags of their own, derived
 * from the precise ones (`enqueueScopeTags`): `market:nl`, `hub:123`.
 */
import {
	DUTY_CACHE_TAG_PREFIX,
	REGISTRY_CACHE_TAG,
	REVALIDATE_MAX_TAGS,
	REVALIDATE_SIGNATURE_HEADER,
	REVALIDATE_TIMESTAMP_HEADER,
	revalidationBody,
	SITEMAP_CACHE_TAG,
	signRevalidation,
} from "@apercura/core/revalidation";
import type { Sql } from "./lib/db";
import { sleep } from "./lib/files";

export const COARSE_TAG_THRESHOLD = 20_000;

/**
 * `practitioner:12` -> `practitioner:*`, `listing:cardiologue:75` -> `listing:*`. A tag
 * without a kind (`sitemap`) is already as coarse as it gets: kept as it is.
 */
export function coarseTag(tag: string): string {
	if (!tag.includes(":")) return tag;
	const prefix = tag.split(":")[0] ?? tag;
	return `${prefix}:*`;
}

export type DrainResult = {
	pending: number;
	sent: number;
	coarse: boolean;
	status: "done" | "skipped" | "unreachable" | "partial";
	error?: string;
};

export async function sendTags(
	appUrl: string,
	secret: string,
	tags: string[],
	attempts = 3,
): Promise<void> {
	const body = revalidationBody(tags);
	let lastError: unknown;
	for (let attempt = 1; attempt <= attempts; attempt++) {
		try {
			const timestamp = Math.floor(Date.now() / 1000);
			const response = await fetch(new URL("/api/revalidate", appUrl), {
				method: "POST",
				body,
				headers: {
					"content-type": "application/json",
					[REVALIDATE_TIMESTAMP_HEADER]: String(timestamp),
					[REVALIDATE_SIGNATURE_HEADER]: signRevalidation(secret, timestamp, body),
				},
				signal: AbortSignal.timeout(15_000),
			});
			if (response.ok) return;
			lastError = new Error(`revalidate answered ${response.status}`);
			if (response.status >= 400 && response.status < 500 && response.status !== 429) break;
		} catch (error) {
			lastError = error;
		}
		if (attempt < attempts) await sleep(1_000 * 2 ** (attempt - 1));
	}
	throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Asks the cache warm-up to start its walk over: the import may only set this column of its
 * row. Never fails the import: a database without the table (an older schema) just warms up
 * on its own schedule.
 */
export async function requestWarmRestart(sql: Sql, log?: (message: string) => void): Promise<void> {
	try {
		await sql`UPDATE directory.cache_warmup SET restart_requested_at = now() WHERE id = 1`;
	} catch (error) {
		log?.(`Cache warm-up restart not requested: ${String(error)}`);
	}
}

/**
 * Enqueues the tags of the views that sum up what the pending precise tags changed, which no
 * precise tag reaches and which a coarse tag reaches only above {@link COARSE_TAG_THRESHOLD}
 * (#275): without them a market's first import, a facility-only one, or any import that opens a
 * place, left the home, the directory index and the hubs as they were built, empty, for weeks.
 *
 * - `market:<cc>`, lowercase, for each market a listing page, place, site or practitioner of
 *   the outbox belongs to: the market's home figures and directory index, which one market's
 *   import expires without touching the others.
 * - `hub:<place id>` for each place whose listing pages changed (a commune's change changes its
 *   department's and region's pages too) and each changed place and its department: the place
 *   hubs, which list a place's specialties and its sub-places.
 *
 * Derived from the rows themselves, so every producer is covered (an import, `etl:places`, a
 * migration) and a drain that failed halfway derives them again.
 */
export async function enqueueScopeTags(sql: Sql): Promise<void> {
	await sql`
		WITH pending AS (
			SELECT split_part(tag, ':', 1) AS kind, split_part(tag, ':', 2) AS a,
				split_part(tag, ':', 3) AS b
			FROM directory.invalidation_outbox
			WHERE tag ~ '^(listing|place|site|practitioner):[^*]'
		),
		listed_places AS (
			SELECT DISTINCT b::integer AS id FROM pending
			WHERE kind = 'listing' AND b ~ '^[0-9]{1,9}$'
		),
		changed_places AS (
			SELECT DISTINCT a::integer AS id FROM pending
			WHERE kind = 'place' AND a ~ '^[0-9]{1,9}$'
		),
		markets AS (
			SELECT b AS country FROM pending WHERE kind = 'listing' AND b ~ '^[a-z]{2}$'
			UNION
			SELECT lower(p.country) FROM directory.places p
			WHERE p.id IN (SELECT id FROM listed_places UNION SELECT id FROM changed_places)
			UNION
			-- A site's market is its place's: a French site's country_code may be 99000.
			SELECT lower(coalesce(pl.country, s.country_code)) FROM directory.sites s
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			WHERE s.id IN (
				SELECT a::integer FROM pending WHERE kind = 'site' AND a ~ '^[0-9]{1,9}$'
			)
			UNION
			SELECT lower(pr.country) FROM directory.practitioners pr
			WHERE pr.id IN (
				SELECT a::integer FROM pending WHERE kind = 'practitioner' AND a ~ '^[0-9]{1,9}$'
			)
		),
		hubs AS (
			SELECT id FROM listed_places
			UNION
			SELECT id FROM changed_places
			UNION
			SELECT d.id FROM directory.places p
			JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
				AND d.code = p.department_code
			WHERE p.id IN (SELECT id FROM changed_places)
		)
		INSERT INTO directory.invalidation_outbox (tag)
		SELECT 'market:' || country FROM markets WHERE country ~ '^[a-z]{2}$'
		UNION
		SELECT 'hub:' || id FROM hubs
		ON CONFLICT (tag) DO NOTHING
	`;
}

/** Enqueues `market:<cc>` for the given markets: what `etl:outbox --markets` sends. */
export async function enqueueMarketTags(sql: Sql, markets: readonly string[]): Promise<number> {
	const tags = [...new Set(markets.map((market) => `market:${market.trim().toLowerCase()}`))];
	const rows = await sql`
		INSERT INTO directory.invalidation_outbox (tag)
		SELECT unnest(${tags}::text[])
		ON CONFLICT (tag) DO NOTHING
		RETURNING id
	`;
	return rows.length;
}

export async function drainOutbox(
	sql: Sql,
	options: { appUrl: string | null; secret: string | null; log?: (message: string) => void },
): Promise<DrainResult> {
	// Whether the precise tags are too many to send one by one: counted before the derived
	// ones, which follow the same mode. Neither the dates (`registry`) nor the on-duty pharmacies
	// (`duty:*`, every hour) are a change of the directory: they never expire the sitemaps nor
	// restart the cache warm-up.
	const [{ pending: queued, changed = 0 } = { pending: 0, changed: 0 }] = await sql<
		{ pending: number; changed: number }[]
	>`
		SELECT count(*)::integer AS pending,
			count(*) FILTER (
				WHERE tag <> ${REGISTRY_CACHE_TAG} AND left(tag, ${DUTY_CACHE_TAG_PREFIX.length}) <> ${DUTY_CACHE_TAG_PREFIX}
			)::integer AS changed
		FROM directory.invalidation_outbox
	`;
	if (changed > 0) await enqueueScopeTags(sql);
	// Whatever changed may change what the sitemaps list: their tag goes with the others (and
	// stays with them when the app cannot be reached).
	await sql`
		INSERT INTO directory.invalidation_outbox (tag)
		SELECT ${SITEMAP_CACHE_TAG}::text WHERE EXISTS (
			SELECT 1 FROM directory.invalidation_outbox
			WHERE tag <> ${REGISTRY_CACHE_TAG} AND left(tag, ${DUTY_CACHE_TAG_PREFIX.length}) <> ${DUTY_CACHE_TAG_PREFIX}
		)
		ON CONFLICT (tag) DO NOTHING
	`;
	const [{ pending } = { pending: 0 }] = await sql<{ pending: number }[]>`
		SELECT count(*)::integer AS pending FROM directory.invalidation_outbox
	`;
	if (pending === 0) return { pending, sent: 0, coarse: false, status: "done" };
	if (!options.appUrl || !options.secret) {
		options.log?.(`${pending} cache tags left in the outbox (APP_URL or REVALIDATE_SECRET unset)`);
		return { pending, sent: 0, coarse: false, status: "skipped" };
	}

	if (queued > COARSE_TAG_THRESHOLD) {
		const rows = await sql<{ tag: string }[]>`
			SELECT DISTINCT CASE WHEN strpos(tag, ':') = 0 THEN tag ELSE split_part(tag, ':', 1) || ':*' END
				AS tag
			FROM directory.invalidation_outbox
		`;
		const tags = rows.map((row) => row.tag);
		try {
			for (let start = 0; start < tags.length; start += REVALIDATE_MAX_TAGS) {
				await sendTags(
					options.appUrl,
					options.secret,
					tags.slice(start, start + REVALIDATE_MAX_TAGS),
				);
			}
		} catch (error) {
			return { pending, sent: 0, coarse: true, status: "unreachable", error: String(error) };
		}
		await sql`DELETE FROM directory.invalidation_outbox`;
		if (changed > 0) await requestWarmRestart(sql, options.log);
		return { pending, sent: pending, coarse: true, status: "done" };
	}

	let sent = 0;
	let lastId = 0;
	while (true) {
		const batch = await sql<{ id: number; tag: string }[]>`
			SELECT id, tag FROM directory.invalidation_outbox
			WHERE id > ${lastId}
			ORDER BY id
			LIMIT ${REVALIDATE_MAX_TAGS}
		`;
		if (batch.length === 0) break;
		lastId = batch[batch.length - 1]?.id ?? lastId;
		const ids = batch.map((row) => row.id);
		try {
			await sendTags(
				options.appUrl,
				options.secret,
				batch.map((row) => row.tag),
			);
		} catch (error) {
			if (sent > 0 && changed > 0) await requestWarmRestart(sql, options.log);
			await sql`
				UPDATE directory.invalidation_outbox
				SET attempts = attempts + 1, last_error = ${String(error).slice(0, 500)}
				WHERE id = ANY (${ids}::bigint[])
			`;
			return {
				pending,
				sent,
				coarse: false,
				status: sent === 0 ? "unreachable" : "partial",
				error: String(error),
			};
		}
		await sql`DELETE FROM directory.invalidation_outbox WHERE id = ANY (${ids}::bigint[])`;
		sent += batch.length;
	}
	if (changed > 0) await requestWarmRestart(sql, options.log);
	return { pending, sent, coarse: false, status: "done" };
}

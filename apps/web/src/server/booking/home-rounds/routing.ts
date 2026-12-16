import type { TravelPoint } from "@apercura/core/booking";
import type { Database } from "@apercura/db";
import { communeTravelTimes } from "@apercura/db/schema";
import { and, count, gt, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { homeRoundsEnabled } from "../config";
import { communeCentres } from "./communes";

/*
 * Optional routing server (ROUTING_URL): travel times by road between commune centres. It is asked
 * by the scheduled job only, and only ever receives the centres of communes: no address, no
 * patient, no practice. Its answers are kept, so a server that is down or removed costs nothing
 * but the road times: the straight line is used instead.
 */

export const ROUTING_LIMITS = {
	requestTimeoutMs: 10_000,
	/** Time one `jobs:tick` gives to the routing server. */
	tickBudgetMs: 30_000,
	/**
	 * Communes on each side of one request: `osrm-routed` refuses tables of more than 100
	 * coordinates unless it is started with a larger `--max-table-size`.
	 */
	communesPerSide: 50,
	/** An answer is asked again after this long (roads change slowly). */
	refreshMs: 90 * 86_400_000,
	/** One no practice needed for this long is deleted. */
	retentionMs: 180 * 86_400_000,
} as const;

/** Base address of the routing server, or null (ROUTING_URL). */
export function routingUrl(env: NodeJS.ProcessEnv = process.env): string | null {
	return env.ROUTING_URL?.trim().replace(/\/+$/, "") || null;
}

export interface RoutingProvider {
	/**
	 * Seconds by road from each source to each destination, `[source][destination]`; null where
	 * there is no road. Throws when the server does not answer as expected.
	 */
	durations(
		sources: readonly TravelPoint[],
		destinations: readonly TravelPoint[],
	): Promise<(number | null)[][]>;
}

const tableAnswer = z.object({
	code: z.literal("Ok"),
	durations: z.array(z.array(z.number().nonnegative().nullable())),
});

/**
 * OSRM's table service (https://project-osrm.org/docs/v5.24.0/api/#table-service):
 * `GET /table/v1/{profile}/{longitude},{latitude};…?sources=0;1&destinations=2;3`, where
 * "`durations[i][j]` gives the travel time from the i-th source to the j-th destination", in
 * seconds, and "can be `null` if no route between `i` and `j` can be found".
 */
export function osrmProvider(
	baseUrl: string,
	fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
): RoutingProvider {
	return {
		async durations(sources, destinations) {
			const coordinates = [...sources, ...destinations]
				.map(({ longitude, latitude }) => `${longitude.toFixed(5)},${latitude.toFixed(5)}`)
				.join(";");
			const indexes = (length: number, offset: number) =>
				Array.from({ length }, (_, index) => index + offset).join(";");
			const query = `sources=${indexes(sources.length, 0)}&destinations=${indexes(destinations.length, sources.length)}&annotations=duration`;
			const response = await fetcher(`${baseUrl}/table/v1/driving/${coordinates}?${query}`, {
				signal: AbortSignal.timeout(ROUTING_LIMITS.requestTimeoutMs),
				headers: { accept: "application/json" },
			});
			if (!response.ok) {
				throw new Error(`The routing server answered ${response.status}`);
			}
			const { durations } = tableAnswer.parse(await response.json());
			if (
				durations.length !== sources.length ||
				durations.some((row) => row.length !== destinations.length)
			) {
				throw new Error("The routing server answered a table of another size");
			}
			return durations;
		},
	};
}

const chunks = <T>(items: readonly T[], size: number): T[][] =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
		items.slice(index * size, (index + 1) * size),
	);

/**
 * Asks for the travel times missing between the communes of each calendar that counts travel from
 * the distance: its service areas and its own commune. Bounded in time, what is left waits for the
 * next tick; the first failure ends the pass.
 */
export async function refreshTravelTimes(
	db: Database,
	options: { nowMs: number; untilMs: number; provider?: RoutingProvider | undefined },
): Promise<{ asked: number; failed: boolean }> {
	const { nowMs } = options;
	await db
		.delete(communeTravelTimes)
		.where(lt(communeTravelTimes.fetchedAt, new Date(nowMs - ROUTING_LIMITS.retentionMs)));
	const url = routingUrl();
	const provider = options.provider ?? (url ? osrmProvider(url) : null);
	if (!homeRoundsEnabled() || !provider) {
		return { asked: 0, failed: false };
	}
	const rows = await db.execute<{ calendar_id: string; code: string }>(sql`
		select r.calendar_id, communes.code
		from care.home_round_settings r
		cross join lateral (
			select unnest(t.service_area_codes) as code
			from care.appointment_types t
			where t.calendar_id = r.calendar_id and t.location = 'home' and t.active
			union
			select p.code
			from care.calendars c
			join directory.sites s on s.id = c.site_id
			join directory.places p on p.id = s.place_id and p.kind in ('commune', 'arrondissement')
			where c.id = r.calendar_id
		) communes
		where r.travel_mode = 'distance'
		order by r.calendar_id, communes.code
	`);
	const byCalendar = new Map<string, string[]>();
	for (const row of rows) {
		byCalendar.set(row.calendar_id, [...(byCalendar.get(row.calendar_id) ?? []), row.code]);
	}
	let asked = 0;
	for (const codes of byCalendar.values()) {
		const centres = await communeCentres(db, codes);
		const sides = chunks([...centres], ROUTING_LIMITS.communesPerSide);
		for (const sources of sides) {
			for (const destinations of sides) {
				if (Date.now() >= options.untilMs) {
					return { asked, failed: false };
				}
				if (await isFresh(db, sources, destinations, nowMs)) {
					continue;
				}
				try {
					const durations = await provider.durations(
						sources.map(([, point]) => point),
						destinations.map(([, point]) => point),
					);
					asked += 1;
					await store(db, sources, destinations, durations, nowMs);
				} catch (error) {
					console.error("Routing server:", error instanceof Error ? error.message : "failed");
					return { asked, failed: true };
				}
			}
		}
	}
	return { asked, failed: false };
}

type Centre = [string, TravelPoint];

async function isFresh(
	db: Database,
	sources: readonly Centre[],
	destinations: readonly Centre[],
	nowMs: number,
): Promise<boolean> {
	const [known] = await db
		.select({ pairs: count() })
		.from(communeTravelTimes)
		.where(
			and(
				inArray(
					communeTravelTimes.fromCode,
					sources.map(([code]) => code),
				),
				inArray(
					communeTravelTimes.toCode,
					destinations.map(([code]) => code),
				),
				gt(communeTravelTimes.fetchedAt, new Date(nowMs - ROUTING_LIMITS.refreshMs)),
			),
		);
	return (known?.pairs ?? 0) >= sources.length * destinations.length;
}

async function store(
	db: Database,
	sources: readonly Centre[],
	destinations: readonly Centre[],
	durations: readonly (readonly (number | null)[])[],
	nowMs: number,
): Promise<void> {
	const fetchedAt = new Date(nowMs);
	const rows = sources.flatMap(([fromCode], i) =>
		destinations.map(([toCode], j) => {
			const seconds = durations[i]?.[j] ?? null;
			return {
				fromCode,
				toCode,
				seconds: seconds === null ? null : Math.round(seconds),
				fetchedAt,
			};
		}),
	);
	await db
		.insert(communeTravelTimes)
		.values(rows)
		.onConflictDoUpdate({
			target: [communeTravelTimes.fromCode, communeTravelTimes.toCode],
			set: { seconds: sql`excluded.seconds`, fetchedAt: sql`excluded.fetched_at` },
		});
}

import {
	distanceTravelMin,
	routeTravelMin,
	type TravelPace,
	type TravelTable,
} from "@apercura/core/booking";
import { communeTravelTimes } from "@apercura/db/schema";
import { and, inArray, or } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { communeCentres } from "./communes";
import { routingUrl } from "./routing";

/**
 * Travel minutes between the communes of `from` and those of `to`, in both directions: the routing
 * server's answer where one is kept, the straight line otherwise, null for a commune without a
 * centre. Reads the database only: no request waits for the routing server.
 */
export async function loadTravelTable(
	db: Executor,
	from: readonly string[],
	to: readonly string[],
	pace: TravelPace,
): Promise<TravelTable> {
	const [here, there] = [[...new Set(from)], [...new Set(to)]];
	if (here.length === 0 || there.length === 0) {
		return () => null;
	}
	const [centres, routes] = await Promise.all([
		communeCentres(db, [...new Set([...here, ...there])]),
		keptRoutes(db, here, there),
	]);
	const seconds = new Map(
		routes.map((route) => [`${route.fromCode}>${route.toCode}`, route.seconds] as const),
	);
	return (a, b) => {
		if (a === null || b === null) {
			return null;
		}
		const routed = a === b ? null : seconds.get(`${a}>${b}`);
		if (routed !== null && routed !== undefined) {
			return routeTravelMin(routed);
		}
		const [start, end] = [centres.get(a), centres.get(b)];
		return start && end ? distanceTravelMin(start, end, pace) : null;
	};
}

/** The routing server's kept answers between two sets of communes; none without a server. */
async function keptRoutes(db: Executor, here: string[], there: string[]) {
	if (!routingUrl()) {
		return [];
	}
	const { fromCode, toCode } = communeTravelTimes;
	return db
		.select()
		.from(communeTravelTimes)
		.where(
			or(
				and(inArray(fromCode, here), inArray(toCode, there)),
				and(inArray(fromCode, there), inArray(toCode, here)),
			),
		);
}

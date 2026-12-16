import "server-only";
import { apiDutySources, dutyCreditSources } from "@apercura/core/api";
import { dutyBoard, dutyMarketOf } from "@apercura/core/duty";
import type { Sql } from "@apercura/db";
import { MARKET_LOCALES, type MarketCountry } from "~/i18n/locales";
import { absoluteUrl } from "~/lib/site-url";
import { type DutyScope, getDutyEntries } from "../queries/duty";
import { creditsOf } from "./credits";
import { ApiProblem } from "./problem";
import type { ApiDuty, DutyQuery } from "./schemas";

/** The part of a rota a place's page reads: a department's, or a commune's. */
async function scopeOf(sql: Sql, country: string, placeId: number | undefined): Promise<DutyScope> {
	if (placeId === undefined) return { kind: "market" };
	const [place] = await sql<{ id: number; kind: string; code: string }[]>`
		SELECT id, kind, code FROM directory.places
		WHERE id = ${placeId} AND country = ${country} AND removed_at IS NULL
	`;
	if (place?.kind === "department") return { kind: "department", place };
	if (place?.kind === "commune" || place?.kind === "arrondissement") {
		return { kind: "commune", place };
	}
	throw new ApiProblem(
		404,
		"PLACE_NOT_FOUND",
		`No department or town ${placeId} in ${country}: see /api/v1/places.`,
	);
}

/**
 * The pharmacies on duty of a country or a place, from now to the last day the website shows:
 * the same rows as its pages (`getDutyEntries`, five minutes old at most), of the rotas allowed.
 */
export async function listDuty(sql: Sql, query: DutyQuery, nowMs: number) {
	const { country } = query;
	const market = dutyMarketOf(country);
	if (!market) throw new ApiProblem(404, "NOT_FOUND", `No rota for ${country}.`);
	const allowed = new Set(apiDutySources(country));
	const scope = await scopeOf(sql, country, query.place);
	const { today } = dutyBoard([], nowMs, market.timeZone);
	const { entries } = await getDutyEntries(country, scope, today);
	const slots = entries.filter((entry) => allowed.has(entry.source));
	const board = dutyBoard(slots, nowMs, market.timeZone);
	const now = new Set(board.now.map((entry) => entry.id));
	// Those on duty first; a day's list repeats what started today.
	const ahead = [
		...board.now,
		...board.days.flatMap((day) => day.slots).filter((entry) => !now.has(entry.id)),
	];
	const locale = MARKET_LOCALES[country as MarketCountry];
	const shown = new Set(ahead.map((entry) => entry.source));
	return {
		data: ahead.map(
			(entry): ApiDuty => ({
				name: entry.name,
				kind: entry.kind,
				starts_at: new Date(entry.startsAt).toISOString(),
				ends_at: new Date(entry.endsAt).toISOString(),
				on_duty_now: now.has(entry.id),
				address: entry.address,
				phone: entry.phone,
				town: entry.place.name,
				place_id: entry.place.id,
				department_code: entry.place.departmentCode,
				url: entry.page
					? absoluteUrl(
							{ pathname: "/praticien/[slug]", params: { slug: entry.page.slug } },
							locale,
						)
					: null,
				source: entry.source,
			}),
		),
		time_zone: market.timeZone,
		...(await creditsOf(country, dutyCreditSources(shown.size > 0 ? [...shown] : [...allowed]))),
	};
}

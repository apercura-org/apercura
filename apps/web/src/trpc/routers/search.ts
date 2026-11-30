import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { MARKET_COUNTRIES, type MarketCountry, marketOf } from "~/i18n/locales";
import { routing } from "~/i18n/routing";
import { suggestListings, translateSearchTerm } from "~/lib/listing-index";
import { suggestsNames } from "~/lib/search-who";
import {
	listingHubsOf,
	suggestEstablishments,
	suggestPlaces,
	suggestPractitioners,
} from "~/server/queries/search";
import { clientRateLimitKey, type RateLimitRule } from "~/server/rate-limit";
import type { Context } from "../init";
import { createTRPCRouter, publicProcedure } from "../init";

/** Suggestions are typed letter by letter: generous, but bounded per client. */
const SUGGEST_LIMIT: RateLimitRule = { max: 120, windowSeconds: 60 };

async function limitSuggestions(ctx: Context) {
	if (!(await ctx.rateLimit(clientRateLimitKey("search", ctx.headers), SUGGEST_LIMIT))) {
		throw new TRPCError({ code: "TOO_MANY_REQUESTS" });
	}
}

const query = z.string().trim().min(1).max(80);
const market = z.enum(MARKET_COUNTRIES as [MarketCountry, ...MarketCountry[]]).optional();

/**
 * Autocomplete of the booklet search. Public, rate limited per client, never
 * ranked by anything but text similarity and population.
 */
export const searchRouter = createTRPCRouter({
	/**
	 * "Qui ?": specialties and professions from the taxonomy (with whether their hub exists, where
	 * choosing one goes without a place), establishments, then practitioners by name; those of
	 * the locale's market, or of the market chosen in the form (`market`), as "Où ?". A text that
	 * names care ("kine") suggests no names that merely look like it (`suggestsNames`).
	 */
	who: publicProcedure
		.input(z.object({ q: query, locale: z.enum(routing.locales), market }))
		.query(async ({ ctx, input }) => {
			await limitSuggestions(ctx);
			const here = marketOf(input.locale);
			const country = input.market ?? here;
			const entries = suggestListings(input.q, input.locale, 5);
			const term = translateSearchTerm(input.q, here, country);
			const [hubs, establishments, practitioners] = await Promise.all([
				country === here
					? listingHubsOf(
							entries.map((entry) => entry.slug),
							country,
						)
					: new Set<string>(),
				input.q.length >= 2 ? suggestEstablishments(input.q, 4, country) : [],
				suggestsNames(input.q, term) ? suggestPractitioners(input.q, 6, country) : [],
			]);
			return {
				listings: entries.map((entry) => ({
					slug: entry.slug,
					label: entry.label,
					hub: hubs.has(entry.slug),
				})),
				establishments,
				practitioners,
			};
		}),

	/**
	 * "Où ?": communes, arrondissements and departments, with their department: those of the
	 * locale's market, or of the market chosen in the form (`market`).
	 */
	where: publicProcedure
		.input(
			z.object({
				q: query,
				locale: z.enum(routing.locales).default("fr"),
				market,
			}),
		)
		.query(async ({ ctx, input }) => {
			await limitSuggestions(ctx);
			const country = input.market ?? marketOf(input.locale);
			const places = input.q.length >= 2 ? await suggestPlaces(input.q, 8, country) : [];
			return {
				places: places.map((place) => ({
					id: place.id,
					kind: place.kind,
					name: place.name,
					// The other name it was found by ("Tallaght" for Dublin), shown and searched.
					alias: place.alias,
					// Austrian and UK places are known by name: no Statistik Austria or ONS code to print.
					departmentCode: country === "FR" ? place.departmentCode : null,
					departmentName: place.departmentName,
				})),
			};
		}),
});

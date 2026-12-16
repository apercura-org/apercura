import { localizedPlaceName, searchPostcodeOf } from "@apercura/core";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { MARKET_COUNTRIES, type MarketCountry, marketOf } from "~/i18n/locales";
import { routing } from "~/i18n/routing";
import { suggestListings, translateSearchTerm } from "~/lib/listing-index";
import { splitWhoSuggestions, suggestsNames } from "~/lib/search-who";
import { suggestPostcodes } from "~/server/queries/postcodes";
import {
	listingHubsOf,
	type PractitionerSuggestion,
	practiceSitesNamed,
	searchPractitioners,
	suggestEstablishments,
	suggestPlaces,
	suggestPractitioners,
} from "~/server/queries/search";
import { clientRateLimitKey, type RateLimitRule } from "~/server/rate-limit";
import { readTownEmbed } from "~/server/town-widget";
import type { Context } from "../init";
import { createTRPCRouter, publicProcedure } from "../init";

/** How many practitioners "Qui ?" suggests. */
const PRACTITIONERS_SUGGESTED = 6;

/**
 * The practitioners suggested for a text: those it names, else those who work at the place of
 * care without a page of its own it names ("ZD Tolmin": the doctors of that health centre, as
 * the search lists them, #288).
 */
async function practitionersFor(q: string, country: MarketCountry) {
	const named = await suggestPractitioners(q, PRACTITIONERS_SUGGESTED, country);
	if (named.length > 0) return named;
	const siteIds = await practiceSitesNamed({ query: q, country });
	if (siteIds.length === 0) return named;
	const { results } = await searchPractitioners({ country, siteIds, page: 1 });
	return results.slice(0, PRACTITIONERS_SUGGESTED).map(
		({ id, slug, titleCode, civilityCode, firstName, lastName, listingSlug, placeName }) =>
			({
				id,
				slug,
				titleCode,
				civilityCode,
				firstName,
				lastName,
				listingSlug,
				placeName,
				practiceKind: null,
			}) satisfies PractitionerSuggestion,
	);
}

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
				// A text that names care suggests only the establishments its words name, never
				// those that merely share a few letters with it ("kiné": not "CMP Enfants Diatkine").
				input.q.length >= 2 ? suggestEstablishments(input.q, 4, country, term !== null) : [],
				suggestsNames(input.q, term) ? practitionersFor(input.q, country) : [],
			]);
			return {
				listings: entries.map((entry) => ({
					slug: entry.slug,
					label: entry.label,
					hub: hubs.has(entry.slug),
				})),
				// A French establishment of FINESS+ (#323) is suggested once, as an establishment; an
				// institution's own page among the establishments too (#350).
				...splitWhoSuggestions(establishments, practitioners),
			};
		}),

	/**
	 * "Où ?": postcodes with their town (`suggestPostcodes`), then communes, arrondissements and
	 * departments, with their department: those of the locale's market, or of the market chosen
	 * in the form (`market`).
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
			// Figures typed: the postcodes with a point first ("20144 Hamburg", #366). A whole
			// postcode is suggested alone: the search lists what is nearest it, not its places.
			const postcodes = input.q.length >= 2 ? await suggestPostcodes(country, input.q) : [];
			const whole = postcodes.length > 0 && searchPostcodeOf(country, input.q) !== null;
			const places =
				input.q.length >= 2 && !whole
					? await suggestPlaces(input.q, 8 - postcodes.length, country)
					: [];
			// A Belgian province or Swiss canton in the form's language (`Luik`, `Genf`, #280).
			const language = input.locale.split("-")[0] ?? input.locale;
			const named = (kind: string, code: string | null, name: string) =>
				code ? localizedPlaceName(country, language, { kind, code, name }) : name;
			return {
				postcodes: postcodes.map((postcode) => ({
					code: postcode.code,
					// The place it is in, in the form's language, else its source's town, which names
					// it too where the place is a district of its city ("10000 Zagreb", #378).
					town:
						postcode.place && !postcode.byTown
							? named(postcode.place.kind, postcode.place.code, postcode.place.name)
							: postcode.town,
				})),
				places: places.map((place) => ({
					id: place.id,
					kind: place.kind,
					name: named(place.kind, place.code, place.name),
					// The other name it was found by ("Tallaght" for Dublin), shown and searched.
					alias: place.alias,
					// Austrian and UK places are known by name: no Statistik Austria or ONS code to print.
					departmentCode: country === "FR" ? place.departmentCode : null,
					departmentName: place.departmentName
						? named("department", place.departmentCode, place.departmentName)
						: null,
				})),
			};
		}),

	/**
	 * What a web site pastes to show a town's health professionals (`/sur-votre-site`): the
	 * snippets of the place `placeId` of the locale's market, in that language; null without one.
	 */
	townEmbed: publicProcedure
		.input(
			z.object({
				placeId: z.number().int().positive().max(2_147_483_647),
				locale: z.enum(routing.locales),
			}),
		)
		.query(async ({ ctx, input }) => {
			await limitSuggestions(ctx);
			return readTownEmbed(input.locale, input.placeId);
		}),
});

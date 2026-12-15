import "server-only";

import {
	isPlaceLookupText,
	isPlaceNameText,
	parseSearchPostcode,
	searchPostcodePrefix,
} from "@apercura/core";
import { countryAdapter } from "@apercura/core/country";
import { publishesNewPatients } from "@apercura/core/new-patients";
import { CARE_KINDS } from "@apercura/core/taxonomy";
import type { Sql } from "@apercura/db";
import type { PendingQuery, Row, TransactionSql } from "postgres";
import type { MarketCountry } from "~/i18n/locales";
import { listingsNamedWithin, normalizeText } from "~/lib/listing-index";
import { type NameQuery, nameQueriesOf } from "~/lib/name-query";
import { OWNER_SHOWS_PHONE } from "~/lib/owner-phone";
import { isDepartmentCity, isRegionCity, REGION_LISTING_MARKETS } from "~/lib/places";
import { label } from "~/lib/practitioner-view";
import { LISTED_AS_TAKING_NEW_PATIENTS } from "~/lib/slovenian-practice";
import { bookingEnabled } from "../booking/config";
import { getSql } from "../db";
import { shownPlaces, stillShown } from "../schedule/read";

/**
 * Search queries. Search is dynamic and never cached as a page: these run on
 * each request (`/recherche`, tRPC suggestions). Rankings are deterministic
 * (similarity, then name, then id; or distance, then id) and never paid.
 * Every query is scoped to one market (`country`): a search never mixes them.
 */

/*
 * Names match with the trigram operator `<%` (served by the GIN index on
 * `search_docs.name_norm`, and on the establishments' names): word similarity at or above
 * `pg_trgm.word_similarity_threshold` (0.6 by default) to the words a name must contain
 * (`NameQuery.words`: every word of a person's name; an establishment's own name without the
 * words of its kind, "Hôpital", "Presidio Ospedaliero", "Centro de Salud"). Of those, a name is
 * kept when each of these words starts one of its words ("dubo" for "Dubois", "mar dub" for
 * "Dubois Marie"; a word before the last may also be the initial a name carries, "Agostino
 * Gemelli" for "Policlinico A. Gemelli"; a word of an establishment's name may also be a near
 * spelling, "Lariboisière" for "Lariboisere"), otherwise only when its word similarity
 * reaches `NAME_SIMILARITY_FLOOR`: a near spelling ("dupond" for "Dupont"), not a name that
 * merely shares a few letters with the text ("kine" is not "Kintz", "dent" not "Denise").
 *
 * They rank by how fully they answer the text (`order`): the exact name first, then the names
 * every word typed starts (its kind words included), then those the required words start,
 * then the rest. An explicitly named care kind leads that rank; otherwise pharmacies come after other
 * establishments within the name rank. Then `rest`: word similarity, similarity to the whole text
 * (the name nearest in length first), the name.
 */

/** Word similarity a name needs when the words typed do not all start its words. */
export const NAME_SIMILARITY_FLOOR = 0.7;

/**
 * A text as `directory.text_norm` normalises it, computed once per run of the statement (an
 * InitPlan), whatever its plan: a value the trigram indexes still take as their key.
 */
function normalisedOnce(sql: Sql, text: string) {
	return sql`(SELECT directory.text_norm(${text}))`;
}

/** Fragments joined by a separator. */
function joined(
	sql: Sql | TransactionSql,
	fragments: readonly PendingQuery<Row[]>[],
	separator: string,
) {
	const [head, ...rest] = fragments;
	if (!head) return sql`NULL`;
	return rest.reduce((all, fragment) => sql`${all}${sql.unsafe(separator)}${fragment}`, head);
}

/**
 * True when every word of `words` (a normalised text) starts a word of `column`. With `loose`,
 * a word before the last may instead be the initial a word of the name is, and, in an
 * establishment's name (`facility`), a word of four letters or more a near spelling of one.
 */
function everyWordStarts(
	sql: Sql,
	words: PendingQuery<Row[]>,
	column: PendingQuery<Row[]>,
	loose: { facility: boolean } | null,
) {
	const looser = loose
		? sql`AND NOT (w.n < cardinality(string_to_array(${words}, ' '))
				AND position(' ' || left(w.word, 1) || ' ' IN ' ' || ${column} || ' ') > 0)
			${loose.facility ? sql`AND NOT (length(w.word) >= 4 AND w.word <% ${column})` : sql``}`
		: sql``;
	return sql`NOT EXISTS (
		SELECT 1 FROM unnest(string_to_array(${words}, ' ')) WITH ORDINALITY AS w(word, n)
		WHERE position(' ' || w.word IN ' ' || ${column}) = 0 ${looser})`;
}

/**
 * The name filter and rank of a text's name queries (`nameQueriesOf`: the text, and the name of
 * the institution it names) against a normalised name column: the trigram match the index
 * serves, the word rule above, and the rank's terms. `exact` are the normalised names an exact
 * name is compared with (the column itself by default). `facility` tells the rows naming an
 * establishment from those naming a person: an establishment's name is matched on its own words
 * (`NameQuery.words`) and may be a near spelling of them; a person's always on every word
 * typed, so "Hôpital Martin" never lists every Dr Martin.
 *
 * Each text is normalised once per run, in a scalar subquery (`normalisedOnce`), never row by
 * row: `text_norm` is inlined into its expression (unaccent, a regular expression), which a
 * statement's generic plan, the one PostgreSQL keeps after its first five runs on a connection,
 * evaluated again for every candidate row, in the filter and in each rank's word rule: 450 to
 * 660 ms for the 24,000 candidates of "Anna" in France, against 90 ms (#288).
 */
function nameMatch(
	sql: Sql,
	queries: readonly NameQuery[],
	column: PendingQuery<Row[]>,
	options: {
		exact?: readonly PendingQuery<Row[]>[];
		/** A row names an establishment: `true` for a column of establishments only. */
		facility: PendingQuery<Row[]> | true;
	},
) {
	const exact = options.exact ?? [column];
	const parts = queries.map((query) => {
		const words = normalisedOnce(sql, query.words.join(" "));
		const full = normalisedOnce(sql, query.full);
		// A word before the last may be an initial ("Agostino" for "A."): the text with those
		// words as initials ("a gemelli") also finds the name, through the same index.
		const initials = [
			...query.words.slice(0, -1).map((word) => normalizeText(word).slice(0, 1)),
			query.words.at(-1) ?? "",
		].join(" ");
		// The required words are a part of every word typed: their match is the index's for both.
		// Only an establishment's name carries an initial ("Policlinico A. Gemelli"): the initials
		// are looked up among the establishments alone (`search_docs_facility_name_trgm_idx`), never
		// among every person who shares a surname and a letter with the text (#288).
		const byInitials = sql`${normalisedOnce(sql, initials)} <% ${column}`;
		const gate =
			query.words.length < 2
				? sql`${words} <% ${column}`
				: options.facility === true
					? sql`(${words} <% ${column} OR ${byInitials})`
					: sql`(${words} <% ${column} OR (${byInitials} AND ${options.facility}))`;
		const establishment = sql`(${everyWordStarts(sql, words, column, { facility: true })}
			OR word_similarity(${words}, ${column}) >= ${NAME_SIMILARITY_FLOOR}::real)`;
		const person = sql`(${everyWordStarts(sql, full, column, { facility: false })}
			OR word_similarity(${full}, ${column}) >= ${NAME_SIMILARITY_FLOOR}::real)`;
		const rule =
			options.facility === true
				? establishment
				: sql`CASE WHEN ${options.facility} THEN ${establishment} ELSE ${person} END`;
		return {
			where: query.wholeWords
				? sql`(${gate} AND position(' ' || ${full} || ' ' IN ' ' || ${column} || ' ') > 0)`
				: sql`(${gate} AND ${rule})`,
			tier: sql`CASE WHEN ${joined(
				sql,
				exact.map((name) => sql`${name} = ${full}`),
				" OR ",
			)} THEN 0
				WHEN ${everyWordStarts(sql, full, column, null)} THEN 1
				WHEN ${everyWordStarts(sql, words, column, null)} THEN 2 ELSE 3 END`,
			similarity: sql`word_similarity(${words}, ${column})`,
			closeness: sql`similarity(${full}, ${column})`,
		};
	});
	const all = (key: "where" | "tier" | "similarity" | "closeness", separator: string) =>
		joined(
			sql,
			parts.map((part) => part[key]),
			separator,
		);
	return {
		where: sql`(${all("where", " OR ")})`,
		order: sql`LEAST(${all("tier", ", ")})`,
		rest: sql`GREATEST(${all("similarity", ", ")}) DESC, GREATEST(${all("closeness", ", ")}) DESC,
			${column}`,
	};
}

/**
 * The listings of pharmacies, ranked after the other establishments of a name ("Gemelli",
 * "San Martino": the hospital before the pharmacies named after it, that would fill the
 * suggestions), unless the text names a pharmacy: those then rank first by their words
 * (`nameMatch`). France's are its pharmacies of FINESS+ (#323), never its pharmacists.
 */
const PHARMACY_LISTINGS: string[] = [...Object.values(CARE_KINDS.pharmacy), "parafarmacie"];

/**
 * A row's rank by the kind of care a name search names beside the name (`listingsNamedWithin`:
 * "Stryn apotek", "UZ Gent", "Oslo legevakt"), ahead of the name rank: first the places of that
 * kind in a town the text names ("Vitusapotek Stryn", in Stryn), then the others of that kind
 * ("Universitaire Ziekenhuizen … Leuven, Campus Pellenberg", in Lubbeek), then the rest (the
 * dental clinics, care homes and GP offices of the town's name). Constant when the text names
 * no kind: the town is read for the rows of the kind only.
 */
function kindNamedRank(
	sql: Sql,
	text: string,
	country: string,
	listing: PendingQuery<Row[]>,
	town: PendingQuery<Row[]>,
) {
	const slugs = listingsNamedWithin(text, country as MarketCountry);
	if (slugs.length === 0) return sql`NULL::integer`;
	return sql`CASE WHEN NOT coalesce(${listing} = ANY (${slugs}::text[]), false) THEN 2
		WHEN position(' ' || directory.text_norm(${town}) || ' '
			IN ' ' || ${normalisedOnce(sql, text)} || ' ') > 0 THEN 0
		ELSE 1 END`;
}

/**
 * The search documents of one market, as the names' trigram indexes key them (0046): a lookup
 * by name reads its market's candidates only, never every market's (#288).
 */
const documentInMarket = (sql: Sql, country: string) =>
	sql`sd.country = ${country} AND ARRAY[sd.country] @> ARRAY[${country}]::text[]`;

/** A search document's kind rank within a name rank: pharmacies after the rest. */
const documentKindRank = (sql: Sql) =>
	sql`coalesce(sd.listing_slug = ANY (${PHARMACY_LISTINGS}::text[]), false)`;

/** Sweden currently lists exactly two kinds. An explicit request for one must never
 * return the other as a name-only fallback (a health centre is not a pharmacy).
 */
function strictSwedishListing(text: string, country: string): string | null {
	if (country !== "SE") return null;
	const kinds = listingsNamedWithin(text, "SE");
	return kinds.length === 1 && (kinds[0] === "vardcentraler" || kinds[0] === "apoteken")
		? (kinds[0] ?? null)
		: null;
}

/** A search document's rank by the kind and town a name search names (`kindNamedRank`). */
const documentKindNamedRank = (sql: Sql, text: string, country: string) =>
	kindNamedRank(sql, text, country, sql`sd.listing_slug`, sql`sd.payload->'site'->>'placeName'`);

/**
 * Whether a search document names an establishment: the facilities of the markets that list
 * them are pages of their own under their name alone, with no first name (`merge-ch.ts`).
 */
const documentNamesFacility = (sql: Sql) => sql`coalesce(sd.payload->>'firstName', '') = ''`;

export type PractitionerSuggestion = {
	id: number;
	slug: string;
	titleCode: string | null;
	civilityCode: string | null;
	firstName: string;
	lastName: string;
	listingSlug: string | null;
	placeName: string | null;
	/**
	 * The kind of the page's main place (`hospital`, `office`…), which says what an
	 * establishment's own page is (#350); null when unknown.
	 */
	practiceKind: string | null;
};

/** Indexable practitioners whose normalized name contains the query's words. */
export async function suggestPractitioners(
	query: string,
	limit = 6,
	country = "FR",
): Promise<PractitionerSuggestion[]> {
	const sql = getSql();
	const listing = strictSwedishListing(query, country);
	const name = nameMatch(sql, nameQueriesOf(query, country as MarketCountry), sql`sd.name_norm`, {
		facility: documentNamesFacility(sql),
	});
	return sql<PractitionerSuggestion[]>`
		SELECT sd.practitioner_id AS id, sd.payload->>'slug' AS slug,
			sd.payload->>'titleCode' AS "titleCode", sd.payload->>'civilityCode' AS "civilityCode",
			sd.payload->>'firstName' AS "firstName", sd.payload->>'lastName' AS "lastName",
			sd.listing_slug AS "listingSlug", sd.payload->'site'->>'placeName' AS "placeName",
			sd.payload->'site'->>'practiceKind' AS "practiceKind"
		FROM directory.search_docs sd
		WHERE sd.indexable AND ${documentInMarket(sql, country)} AND ${name.where}
			${listing ? sql`AND sd.listing_slug = ${listing}` : sql``}
		ORDER BY ${documentKindNamedRank(sql, query, country)}, ${name.order}, ${documentKindRank(sql)},
			${name.rest}, sd.practitioner_id
		LIMIT ${limit}
	`;
}

export type PlaceSuggestion = {
	id: number;
	/** A region only in a market whose regions have pages (`REGION_LISTING_MARKETS`). */
	kind: "region" | "department" | "commune" | "arrondissement";
	code: string;
	name: string;
	slug: string;
	departmentCode: string | null;
	departmentName: string | null;
	departmentSlug: string | null;
	regionCode: string | null;
	population: number | null;
	/**
	 * The other name the place was found by (`directory.place_names`: "Tallaght" for Dublin,
	 * "Нарва" for Narva), or null when it was found by its own name.
	 */
	alias: string | null;
};

/** The columns of a `PlaceSuggestion`, for the place alias given (its department as `d`). */
export const placeColumns = (alias: string, otherName = "NULL::text") => `
	${alias}.id, ${alias}.kind, ${alias}.code, ${alias}.name, ${alias}.slug,
	${alias}.department_code AS "departmentCode", d.name AS "departmentName",
	d.slug AS "departmentSlug", ${alias}.region_code AS "regionCode", ${alias}.population,
	${otherName} AS alias
`;

/**
 * The kinds of places "Où ?" names, for the place alias `p` (a plain string: the codes are
 * constants): communes, arrondissements, departments, and the regions of the markets whose
 * regions have pages (`REGION_LISTING_MARKETS`: "London", "Lazio", "Ticino", "Scotland").
 *
 * The four kinds come first, as a plain `IN`: it implies the predicate of the places' name
 * indexes (`places_name_norm_idx`, `places_name_trgm_idx`, 0043), which an `OR` of the kinds
 * does not, and without which each lookup reads every place of its markets (#255).
 */
const NAMED_KINDS = (alias: string) =>
	`(${alias}.kind IN ('commune', 'arrondissement', 'department', 'region') AND (${alias}.kind <> 'region' OR ${alias}.country IN (${[
		...REGION_LISTING_MARKETS,
	]
		.map((code) => `'${code}'`)
		.join(", ")})))`;

/**
 * Of the places found for one name in one market, those it means: a region that is a city
 * (`isRegionCity`: London) rather than the places inside it that bear its name (Westminster's
 * town of London); else a commune rather than the department or region of its name ("Paris" and
 * "Wien" name both a commune and its department, "Genève" a commune and its canton: the commune,
 * whose pages are the department's when it is a department city anyway).
 */
/** Zagreb is a city whose districts are communes, and the whole city is county 21.
 * Do not interpret the public alias "Zagreb" as just one of those districts.
 */
function isZagrebCity(row: PlaceSuggestion, country: string): boolean {
	return country === "HR" && row.kind === "department" && row.code === "21";
}

function placesMeant<T extends PlaceSuggestion>(rows: T[], country: string): T[] {
	const zagreb = rows.find((row) => isZagrebCity(row, country));
	if (zagreb) return [zagreb];
	const city = rows.find((row) => row.kind === "region" && isRegionCity(country, row.code));
	const kept = city
		? rows.filter((row) => row === city || (row.kind !== "region" && row.regionCode !== city.code))
		: rows;
	if (city) return kept;
	const communes = kept.filter((row) => row.kind === "commune" || row.kind === "arrondissement");
	return communes.length > 0 ? communes : kept;
}

/** The places of rows, each once (the first row of a place: its own name before another). */
function oncePerPlace<T extends { id: number }>(rows: T[]): T[] {
	const seen = new Set<number>();
	return rows.filter((row) => {
		if (seen.has(row.id)) return false;
		seen.add(row.id);
		return true;
	});
}

/**
 * Places for "Où ?": names starting with the query first, then by word
 * similarity, then by population, so the largest homonym comes first.
 *
 * A whole postcode of the market (`parseSearchPostcode`: `33100` in Finland, `411 22` in Sweden,
 * `TR18` in the UK) suggests exactly the places the search finds for it (`placesByPostcode`), so
 * the suggestions and the search page never disagree. The start of one (`searchPostcodePrefix`:
 * `690`, `411 2`, `33-3`) is matched against the start of the places' postcodes, through the
 * trigram index on `postcode_words` (0035), and of their places of care's, through
 * `sites_postcode_place_idx` (0037): never a read of every place of the market.
 *
 * The places' other names (`directory.place_names`, 0040) are suggested too, through their
 * trigram index: "Tallag" suggests Tallaght, in Dublin; "Нарв" suggests Нарва, Narva's. A place
 * is suggested once, by its own name when that matches. A text in a script no place name
 * normalises to suggests nothing, without a query.
 */
export async function suggestPlaces(
	query: string,
	limit = 8,
	country = "FR",
): Promise<PlaceSuggestion[]> {
	if (parseSearchPostcode(country, query)) return placesByPostcode(country, query, limit);
	const prefix = searchPostcodePrefix(country, query);
	if (!prefix && !isPlaceNameText(query)) return [];
	const sql = getSql();
	// The typed text's forms as expressions of the parameter, never columns of a CTE: the planner
	// folds them into constants, which the trigram and postcode indexes need (#255).
	const v = () => sql`directory.text_norm(${query})`;
	const k = () => sql`directory.place_name_key(${query})`;
	// The places matched, each way through its own index: by name, and while a postcode is being
	// typed, by their postcodes and their places of care's.
	const matches = [
		sql`SELECT p.id FROM directory.places p
			WHERE p.country = ${country} AND ${sql.unsafe(NAMED_KINDS("p"))} AND p.removed_at IS NULL
				AND ${v()} <> '' AND ${v()} <% directory.text_norm(p.name)`,
	];
	if (prefix) {
		matches.push(
			sql`SELECT p.id FROM directory.places p
				WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement', 'department')
					AND p.removed_at IS NULL
					AND directory.postcode_words(p.postcodes) LIKE ${`% ${prefix}%`}
					-- The index finds a word starting with the number; a postcode must start with it.
					AND EXISTS (SELECT 1 FROM unnest(p.postcodes) AS pc WHERE pc LIKE ${`${prefix}%`})`,
			sql`SELECT s.place_id FROM directory.sites s
				JOIN directory.places p ON p.id = s.place_id
				WHERE s.removed_at IS NULL AND s.place_id IS NOT NULL AND s.postcode IS NOT NULL
					AND s.postcode LIKE ${`${prefix}%`}
					AND p.country = ${country} AND p.kind IN ('commune', 'arrondissement')
					AND p.removed_at IS NULL`,
		);
	}
	// A name typed whole comes first, a place's own or another of its names, before the names it
	// only resembles: "Kirkenes", a town of Sør-Varanger, before Birkenes, a municipality. Another
	// name several places go by (a village's name in seven towns) comes after the places whose own
	// name holds the name as a whole word: "Dubrava" offers Zagreb's districts Gornja Dubrava and
	// Donja Dubrava before the villages of that name in other towns (#347). One place's other name
	// still comes before them: Jessheim, Ullensaker's town, before Jessheim Nord.
	const whole = (name: PendingQuery<Row[]>) =>
		sql`(' ' || ${name} || ' ') LIKE ('% ' || ${v()} || ' %')`;
	const rows = await sql<
		(PlaceSuggestion & { matched: string; exact: boolean; whole: boolean; shared: number })[]
	>`
		SELECT ranked.* FROM (
		SELECT found.*,
			count(*) FILTER (WHERE found.exact AND found.alias IS NOT NULL) OVER () AS shared
		FROM (
			(SELECT ${sql.unsafe(placeColumns("p"))}, directory.text_norm(p.name) AS matched,
				directory.text_norm(p.name) = ${v()} AS exact,
				${whole(sql`directory.text_norm(p.name)`)} AS whole
			FROM directory.places p
			LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
				AND d.code = p.department_code
			WHERE p.id IN (${joined(sql, matches, " UNION ")})
			ORDER BY (directory.text_norm(p.name) = ${v()}) DESC,
				${whole(sql`directory.text_norm(p.name)`)} DESC,
				(directory.text_norm(p.name) LIKE ${v()} || '%') DESC,
				word_similarity(${v()}, directory.text_norm(p.name)) DESC,
				p.population DESC NULLS LAST, p.id
			LIMIT ${limit})
			UNION ALL
			-- Their other names, the best-matching one of each place, in the script typed.
			(SELECT * FROM (
				SELECT DISTINCT ON (p.id) ${sql.unsafe(placeColumns("p", "n.name"))}, n.name_key AS matched,
					n.name_key = ${k()} AS exact, false AS whole
				FROM directory.place_names n
				JOIN directory.places p ON p.id = n.place_id
				LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
					AND d.code = p.department_code
				WHERE n.country = ${country} AND ${k()} <> '' AND ${k()} <% n.name_key
					AND p.removed_at IS NULL AND ${sql.unsafe(NAMED_KINDS("p"))}
				ORDER BY p.id, (n.name_key = ${k()}) DESC, (n.name_key LIKE ${k()} || '%') DESC,
					word_similarity(${k()}, n.name_key) DESC,
					(directory.text_norm(n.name) = '') = (${v()} = '') DESC, n.name
			) other
			ORDER BY other.exact DESC, (other.matched LIKE ${k()} || '%') DESC,
				word_similarity(${k()}, other.matched) DESC, other.population DESC NULLS LAST, other.id
			LIMIT ${limit})
		) found
		) ranked
		ORDER BY CASE
				WHEN ranked.exact AND ranked.alias IS NULL THEN 0
				WHEN ranked.exact AND ranked.shared = 1 THEN 1
				WHEN ranked.whole THEN 2
				WHEN ranked.exact THEN 3
				ELSE 4
			END,
			(ranked.matched LIKE ${k()} || '%') DESC,
			word_similarity(${k()}, ranked.matched) DESC, (ranked.alias IS NULL) DESC,
			ranked.population DESC NULLS LAST, ranked.id
	`;
	const distinct = withoutPlacesOfCity(oncePerPlace(rows), country);
	const zagreb =
		normalizeText(query) === "zagreb"
			? distinct.find((row) => isZagrebCity(row, country))
			: undefined;
	return (zagreb ? [zagreb, ...distinct.filter((row) => row.id !== zagreb.id)] : distinct)
		.slice(0, limit)
		.map(({ matched: _, exact: __, whole: ___, shared: ____, ...place }) => place);
}

/**
 * Suggestions without the places inside a region that is a city and bear its name (London's
 * town in Westminster beside the region of London), as the search page reads them
 * (`placesMeant`).
 */
function withoutPlacesOfCity<T extends PlaceSuggestion>(rows: T[], country: string): T[] {
	const cities = rows.filter((row) => row.kind === "region" && isRegionCity(country, row.code));
	return rows.filter(
		(row) =>
			row.kind === "region" ||
			!cities.some(
				(city) =>
					row.regionCode === city.code && normalizeText(row.name) === normalizeText(city.name),
			),
	);
}

/**
 * The places of a postcode of a market ("Où ?" read by `parseSearchPostcode`), largest first:
 *
 * 1. the places whose own postcodes have it (France's, Switzerland's, Slovenia's and Cyprus's
 *    postcode lists, the seat's in Germany), the arrondissement of a Paris, Lyon or Marseille
 *    postcode rather than its city;
 * 2. else the places its places of care are in, by the postcode their address gives (each import
 *    stores it in the market's written form): what finds `33100` in Tampere, `411 22` in Göteborg
 *    or `LV-1050` in Rīga in a market whose places carry no postcode list. A place holding less
 *    than a tenth of the code's places of care (an address misplaced, a code at a border) is left
 *    out, so a stray address does not make the search ask which place;
 * 3. else, for a whole UK postcode, Eircode or Maltese postcode, the places of its area alone
 *    (`TR18` for `TR18 4EL`, `D02` for `D02 X285`), found the same two ways; an area typed alone
 *    goes there directly.
 *
 * Every step is an index lookup (`places_postcodes_idx`, `sites_postcode_place_idx`).
 */
export async function placesByPostcode(
	country: string,
	typed: string,
	limit = 10,
): Promise<PlaceSuggestion[]> {
	const postcode = parseSearchPostcode(country, typed);
	if (!postcode) return [];
	const sql = getSql();
	const own = (code: string) => sql<PlaceSuggestion[]>`
		SELECT ${sql.unsafe(placeColumns("p"))}
		FROM directory.places p
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement')
			AND p.removed_at IS NULL AND p.postcodes @> ARRAY[${code}]::text[]
			AND NOT (p.kind = 'commune' AND EXISTS (
				SELECT 1 FROM directory.places a
				WHERE a.parent_id = p.id AND a.kind = 'arrondissement'
					AND a.postcodes @> ARRAY[${code}]::text[]))
		ORDER BY p.population DESC NULLS LAST, p.id
		LIMIT ${limit}
	`;
	const ofSites = (pattern: string) => sql<PlaceSuggestion[]>`
		WITH hits AS (
			SELECT s.place_id, count(*)::integer AS sites
			FROM directory.sites s
			WHERE s.removed_at IS NULL AND s.place_id IS NOT NULL AND s.postcode IS NOT NULL
				AND s.postcode LIKE ${pattern}
			GROUP BY s.place_id
		), ranked AS (
			SELECT p.id, p.kind, p.code, p.name, p.slug, p.department_code, p.region_code, p.population,
				p.country, h.sites, max(h.sites) OVER () AS top
			FROM hits h
			JOIN directory.places p ON p.id = h.place_id
			WHERE p.country = ${country} AND p.kind IN ('commune', 'arrondissement')
				AND p.removed_at IS NULL
		)
		SELECT ${sql.unsafe(placeColumns("p"))}
		FROM ranked p
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE p.sites * 10 >= p.top
		ORDER BY p.sites DESC, p.population DESC NULLS LAST, p.id
		LIMIT ${limit}
	`;
	const full = postcode.code === postcode.area ? null : postcode.code;
	if (full) {
		const places = await own(full);
		if (places.length > 0) return places;
		const located = await ofSites(full);
		if (located.length > 0) return located;
	}
	if (!postcode.area) return [];
	const places = await own(postcode.area);
	if (places.length > 0) return places;
	return ofSites(`${postcode.area} %`);
}

export type EstablishmentSuggestion = {
	slug: string;
	name: string;
	/** `hospital`, `health_center`… (`sites.kind`). */
	kind: string;
	/**
	 * The listing of a French establishment's kind of FINESS+ (`pharmacie`, `ehpad`, #323), which
	 * says what it is better than the kind of place; null for the other establishments.
	 */
	listingSlug: string | null;
	placeName: string | null;
};

export type EstablishmentResult = EstablishmentSuggestion & {
	addressLine: string | null;
	postcode: string | null;
	/**
	 * E.164 phone, when the registry publishes one; its own page's (FINESS+) only while that page's
	 * owner shows it (`OWNER_SHOWS_PHONE`).
	 */
	phone: string | null;
};

/**
 * Establishments by name: the places of care of a market with a public page (a slug, and a
 * practitioner with a page practising there, as the page itself asks), matched as
 * practitioners' names are (`nameMatch`) on both their names, the directory's and FINESS's
 * (`site_name_norm`, its trigram index `sites_name_norm_trgm_idx`, 0039), hospitals first
 * within a rank, then health centres, then the rest; a kind the text names beside the name
 * first ("Pharmacie Martin", `kindNamedRank`). With a place, those in it (its arrondissements,
 * or the communes of a department), as a search's practitioners.
 *
 * `strict`: only the names each word typed starts, or the name itself (`nameMatch`'s first two
 * ranks), never a near spelling nor a name that shares a few letters with the text: the
 * suggestions for a text that names care ("kiné": the physiotherapists' listing, never "CMP
 * Enfants Diatkine" nor "Clinique … Kantys", #352).
 */
export async function findEstablishments(input: {
	query: string;
	country?: string;
	placeId?: number;
	limit: number;
	strict?: boolean;
}): Promise<EstablishmentResult[]> {
	const sql = getSql();
	const country = input.country ?? "FR";
	const listing = strictSwedishListing(input.query, country);
	const siteKind =
		listing === "vardcentraler" ? "health_center" : listing === "apoteken" ? "office" : null;
	const column = sql`directory.site_name_norm(s.finess_name, s.name)`;
	const name = nameMatch(sql, nameQueriesOf(input.query, country as MarketCountry), column, {
		exact: [sql`directory.text_norm(s.finess_name)`, sql`directory.text_norm(s.name)`],
		facility: true,
	});
	const placeId = input.placeId ?? null;
	const rows = await sql<EstablishmentResult[]>`
		SELECT s.slug, coalesce(s.finess_name, s.name) AS name, s.kind,
			own.listing_slug AS "listingSlug",
			directory.address_town(s.country_code, s.commune_label, pl.name) AS "placeName",
			coalesce(s.geo_address_line, s.address_line) AS "addressLine", s.postcode,
			-- The site's number, unless it is the place of an own page whose owner hid its phone (as
			-- the establishment's page, getEstablishment).
			coalesce(
				CASE WHEN own.site_id = s.id AND NOT own.shows_phone THEN NULL ELSE s.phone END,
				CASE WHEN own.shows_phone THEN own.phone END
			) AS phone
		FROM directory.sites s
		JOIN directory.places pl ON pl.id = s.place_id
		-- The establishment's own page of FINESS+ (#323): its kind, and its own number unless its
		-- owner hid it.
		LEFT JOIN LATERAL (
			SELECT p.listing_slug, coalesce(f.phone, a.ameli_phone) AS phone, f.id AS site_id,
				${sql.unsafe(OWNER_SHOWS_PHONE("p.id"))} AS shows_phone
			FROM directory.practitioners p
			JOIN directory.activities a ON a.practitioner_id = p.id AND a.removed_at IS NULL
			JOIN directory.sites f ON f.id = a.site_id
			WHERE p.country = 'FR' AND p.id_scheme = 'FR-FINESS' AND p.status = 'active'
				AND p.national_id = s.finess_et
			LIMIT 1
		) own ON true
		WHERE s.slug IS NOT NULL AND s.removed_at IS NULL AND pl.country = ${country}
			AND ${name.where}
			${siteKind ? sql`AND s.kind = ${siteKind}` : sql``}
			${input.strict ? sql`AND ${name.order} <= 1` : sql``}
			${
				placeId
					? sql`AND EXISTS (
						SELECT 1 FROM directory.places target WHERE target.id = ${placeId}
							AND (pl.id = target.id OR pl.parent_id = target.id
								OR (target.kind = 'department' AND pl.department_code = target.code)
								OR (target.kind = 'region' AND pl.country = target.country
									AND pl.region_code = target.code)))`
					: sql``
			}
			AND EXISTS (
				SELECT 1 FROM directory.activities a
				JOIN directory.practitioner_pages pg ON pg.practitioner_id = a.practitioner_id
				WHERE a.site_id = s.id AND a.removed_at IS NULL AND NOT a.hidden
					AND a.practice_kind IN ('office', 'health_center', 'hospital'))
		ORDER BY ${name.order},
			${kindNamedRank(sql, input.query, country, sql`own.listing_slug`, sql`pl.name`)},
			CASE s.kind WHEN 'hospital' THEN 0 WHEN 'health_center' THEN 1 ELSE 2 END,
			${name.rest}, s.id
		LIMIT ${input.limit}
	`;
	return rows.map((row) => ({
		...row,
		name: label(row.name) ?? row.name,
		addressLine: label(row.addressLine),
	}));
}

/** How many places of care a name may name (`practiceSitesNamed`): one health centre's units. */
const PRACTICE_SITES_NAMED = 50;

/**
 * The places of care without a page of their own (health centres and hospitals) that a text
 * names as an establishment's name, in a market (and a place): "Zdravstveni dom Tolmin", "ZD
 * Ljubljana" (#288). Slovenia's doctors work at their health centre, whose name is on each of
 * their pages but has no page itself: the search lists the doctors who work there
 * (`searchPractitioners` with `siteIds`).
 *
 * Only the names every word typed starts, or the name itself (`nameMatch`'s first two ranks:
 * "ZD Ljubljana" is Zdravstveni dom Ljubljana, never every place of care of Ljubljana), and of
 * those the best ranked; none for a text that does not word an establishment's name
 * (`NameQuery.facility`: a person's name names nobody's workplace). Through
 * `sites_practice_name_trgm_idx` (0046).
 */
export async function practiceSitesNamed(input: {
	query: string;
	country: string;
	placeId?: number;
}): Promise<number[]> {
	if (strictSwedishListing(input.query, input.country) === "apoteken") return [];
	const queries = nameQueriesOf(input.query, input.country as MarketCountry);
	if (!queries.some((query) => query.facility)) return [];
	const sql = getSql();
	const column = sql`directory.site_name_norm(s.finess_name, s.name)`;
	const name = nameMatch(sql, queries, column, {
		exact: [sql`directory.text_norm(s.finess_name)`, sql`directory.text_norm(s.name)`],
		facility: true,
	});
	const placeId = input.placeId ?? null;
	const rows = await sql<{ id: number; tier: number }[]>`
		SELECT s.id, ${name.order} AS tier
		FROM directory.sites s
		JOIN directory.places pl ON pl.id = s.place_id
		WHERE s.slug IS NULL AND s.removed_at IS NULL AND s.kind IN ('health_center', 'hospital')
			-- A French establishment's own place (#323) has its page, under the registry site's slug.
			AND s.source <> 'finess'
			AND pl.country = ${input.country} AND ${name.where}
			${
				placeId
					? sql`AND EXISTS (
						SELECT 1 FROM directory.places target WHERE target.id = ${placeId}
							AND (pl.id = target.id OR pl.parent_id = target.id
								OR (target.kind = 'department' AND pl.department_code = target.code)
								OR (target.kind = 'region' AND pl.country = target.country
									AND pl.region_code = target.code)))`
					: sql``
			}
		ORDER BY 2, s.id
		LIMIT ${PRACTICE_SITES_NAMED}
	`;
	const best = rows[0]?.tier;
	if (best === undefined || best > 1) return [];
	return rows.filter((row) => row.tier === best).map((row) => Number(row.id));
}

/**
 * Establishments for "Qui ?" (`findEstablishments`), in the market searched; `strict` for a text
 * that names care.
 */
export async function suggestEstablishments(
	query: string,
	limit = 4,
	country = "FR",
	strict = false,
): Promise<EstablishmentSuggestion[]> {
	const rows = await findEstablishments({ query, country, limit, strict });
	return rows.map(({ slug, name, kind, listingSlug, placeName }) => ({
		slug,
		name,
		kind,
		listingSlug,
		placeName,
	}));
}

/** The listing slugs of `slugs` whose market-wide hub exists in a market (`listingHubExists`). */
export async function listingHubsOf(
	slugs: readonly string[],
	country = "FR",
): Promise<Set<string>> {
	if (slugs.length === 0) return new Set();
	const keys = slugs.map((slug) => `${slug}:${country.toLowerCase()}`);
	const rows = await getSql()<{ slug: string }[]>`
		SELECT listing_slug AS slug FROM directory.landing_pages WHERE key = ANY (${keys}::text[])
	`;
	return new Set(rows.map((row) => row.slug));
}

/**
 * The words an Estonian place's name ends with, after its own name: its kind in the
 * administrative and settlement division (EHAK), or none.
 */
const EE_PLACE_KINDS = ["", " linn", " vald", " alev", " alevik", " küla", " linnaosa"] as const;

/**
 * A place's name that ends with a qualifier in brackets ("Küsnacht (ZH)", "Rabat (Gozo)"), and
 * its name before the qualifier, normalised: the predicate and the expression of
 * `places_bracketed_name_idx` (0046), written as the index writes them so the planner uses it.
 */
const BRACKETED_NAME = String.raw`p.name ~ '\)\s*$'`;
const NAME_BEFORE_BRACKETS = String.raw`directory.text_norm(regexp_replace(p.name, '\s*\([^()]*\)\s*$', ''))`;

/** What narrows the places of a name: a department's code (`(75)`), the place chosen (`lieu`). */
type PlaceNarrowing = { hint?: string | null; placeId?: number | null };

/**
 * The places of some markets a name names exactly (its normalised form, optionally narrowed by
 * a department code or to the place chosen among homonyms), with their market: one probe of `places_name_norm_idx` (0037) for all of
 * them. Estonia's places carry their kind in their name ("Tartu linn", "Haabneeme alevik", "Rae
 * vald", "Pirita linnaosa"), which nobody types: there, the name alone names them too.
 *
 * In the same query, one probe of `place_names_key_idx` (0040) finds the places whose other
 * name it is (`directory.place_names`: "Tallaght" for Dublin, "Helsingfors" for Helsinki, "Нарва"
 * for Narva, "Famagusta" for its district). A market's own names come first: its places found by
 * another name are kept only where none bears the name itself. Nothing is looked up for a text
 * no name normalises to (`isPlaceLookupText`: "ナルヴァ").
 */
async function placesNamed(
	sql: Sql | TransactionSql,
	countries: readonly string[],
	where: string,
	narrow: PlaceNarrowing,
	limit: number,
): Promise<(PlaceSuggestion & { country: string })[]> {
	if (countries.length === 0 || !isPlaceLookupText(where)) return [];
	// A department's code or the place's own, in any market's case (`E06000063`, `osni49`), and
	// the place chosen among homonyms: conditions on the few rows the name finds.
	const hint = narrow.hint?.toUpperCase() ?? null;
	const narrowed = sql`(${hint}::text IS NULL OR upper(p.department_code) = ${hint}::text
		OR upper(p.code) = ${hint}::text)
		AND (${narrow.placeId ?? null}::integer IS NULL OR p.id = ${narrow.placeId ?? null}::integer)`;
	// The name's forms as conditions the planner can estimate (#214): `= ANY (ARRAY(…))` is
	// estimated at a thousand rows or more, a parallel plan whose workers cost 25 to 65 ms for a
	// probe of a few rows. Without Estonia, the one form is an equality on the index's own
	// expression; with it, an `IN` list of its seven forms, the other markets kept to the exact
	// name. Not a semi-join over `unnest()`: once the statement's plan is generic (after five
	// runs), the markets are a parameter, and the planner read every place of those markets
	// through the index's first column and normalised each name to join it (#255). Each form of
	// the list is a probe of the index on the market and the name, in any plan.
	const name = countries.includes("EE")
		? sql`directory.text_norm(p.name) IN (${joined(
				sql,
				EE_PLACE_KINDS.map((kind) => sql`directory.text_norm(${where + kind})`),
				", ",
			)})
			AND CASE WHEN p.country = 'EE' THEN true ELSE directory.text_norm(p.name) = q.v END`
		: sql`directory.text_norm(p.name) = directory.text_norm(${where})`;
	const markets = countries as string[];
	const rows = await sql<
		(PlaceSuggestion & { country: string; exact: boolean; bracketed: boolean })[]
	>`
		WITH q AS (
			SELECT directory.text_norm(${where}) AS v, directory.place_name_key(${where}) AS k
		)
		(SELECT ${sql.unsafe(placeColumns("p"))}, p.country, directory.text_norm(p.name) = q.v AS exact,
			false AS bracketed
		FROM directory.places p
		CROSS JOIN q
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE p.country = ANY (${markets}::text[])
			AND ${sql.unsafe(NAMED_KINDS("p"))} AND p.removed_at IS NULL
			AND q.v <> ''
			AND ${name}
			AND ${narrowed}
		ORDER BY p.population DESC NULLS LAST, p.id
		LIMIT ${limit})
		UNION ALL
		(SELECT DISTINCT ON (p.population, p.id) ${sql.unsafe(placeColumns("p", "n.name"))}, p.country,
			true AS exact, false AS bracketed
		FROM directory.place_names n
		CROSS JOIN q
		JOIN directory.places p ON p.id = n.place_id
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		-- The key as an expression of the parameter (a constant to the planner), not q.k: a probe
		-- of place_names_key_idx on the market and the key.
		WHERE n.country = ANY (${markets}::text[]) AND q.k <> ''
			AND n.name_key = directory.place_name_key(${where})
			AND ${sql.unsafe(NAMED_KINDS("p"))} AND p.removed_at IS NULL
			AND ${narrowed}
		-- The name in the script typed ("Фамагуста" or "Famagusta": one key).
		ORDER BY p.population DESC NULLS LAST, p.id, (directory.text_norm(n.name) = '') = (q.v = '') DESC,
			n.name
		LIMIT ${limit})
		UNION ALL
		-- The names with a qualifier in brackets, by the name before it ("Küsnacht" for "Küsnacht
		-- (ZH)", "Rabat" for "Rabat (Gozo)"): a probe of places_bracketed_name_idx (0046).
		(SELECT ${sql.unsafe(placeColumns("p"))}, p.country, false AS exact, true AS bracketed
		FROM directory.places p
		CROSS JOIN q
		LEFT JOIN directory.places d ON d.country = p.country AND d.kind = 'department'
			AND d.code = p.department_code
		WHERE p.country = ANY (${markets}::text[])
			AND ${sql.unsafe(NAMED_KINDS("p"))} AND p.removed_at IS NULL
			AND q.v <> ''
			AND ${sql.unsafe(BRACKETED_NAME)}
			AND ${sql.unsafe(NAME_BEFORE_BRACKETS)} = directory.text_norm(${where})
			AND ${narrowed}
		ORDER BY p.population DESC NULLS LAST, p.id
		LIMIT ${limit})
	`;
	// Only Estonia's names are read with their kind after them. A name with a qualifier in
	// brackets only where no place of the market bears the name itself; another name only where
	// no place of the market bears the name, with or without a qualifier.
	const own = new Set(
		rows.filter((row) => row.alias === null && !row.bracketed).map((row) => row.country),
	);
	const named = new Set(rows.filter((row) => row.alias === null).map((row) => row.country));
	return oncePerPlace(
		rows.filter(
			(row) =>
				(row.alias === null && !row.bracketed && (row.exact || row.country === "EE")) ||
				(row.bracketed && !own.has(row.country)) ||
				(row.alias !== null && (!named.has(row.country) || isZagrebCity(row, row.country))),
		),
	).map(({ exact: _, bracketed: __, ...place }) => place);
}

/**
 * Places a "Où ?" text names exactly in a market: a postcode of that market (`placesByPostcode`),
 * or a name (optionally narrowed by a department code, or to the place chosen among its
 * homonyms), its own or another of its names (`placesNamed`), as `placesMeant` reads them.
 * Several rows mean homonyms.
 */
export async function matchPlaces(input: {
	country?: string;
	where: string;
	postcode?: string;
	departmentHint?: string;
	/** The place chosen among homonyms (`lieu`): kept alone when it bears the name. */
	placeId?: number;
}): Promise<PlaceSuggestion[]> {
	const country = input.country ?? "FR";
	if (input.postcode) return placesByPostcode(country, input.postcode);
	const hint = input.departmentHint ?? null;
	const sql = getSql();
	// The place chosen, when it bears the name typed in this market; else (the name edited since,
	// another market chosen, a place since removed) every place of the name, as without it.
	const chosen = input.placeId
		? await placesNamed(sql, [country], input.where, { hint, placeId: input.placeId }, 10)
		: [];
	const rows =
		chosen.length > 0 ? chosen : await placesNamed(sql, [country], input.where, { hint }, 10);
	return placesMeant(
		rows.map(({ country: _, ...place }) => place),
		country,
	);
}

/** How long the lookup of a name across the other markets may take before it is given up. */
export const PLACES_ACROSS_TIMEOUT_MS = 1500;

/**
 * The places a name names exactly in other markets than the one searched, by market: one query
 * for all of them (`placesNamed`), bound by `PLACES_ACROSS_TIMEOUT_MS` (the statement timeout of
 * its transaction): a lookup that takes longer finds nothing, and the search stays in its market. What the redirect asks when the
 * market searched knows no place of that name ("Glasgow" from France).
 */
export async function matchPlacesAcross(
	countries: readonly string[],
	where: string,
	departmentHint?: string,
): Promise<Map<string, PlaceSuggestion[]>> {
	const found = new Map<string, PlaceSuggestion[]>();
	if (countries.length === 0 || !isPlaceNameText(where)) return found;
	let rows: (PlaceSuggestion & { country: string })[];
	try {
		rows = await getSql().begin(async (tx) => {
			// One statement for both settings (a round trip each before #255). A probe of one
			// index: starting parallel workers would cost more than the lookup.
			await tx`
				SELECT set_config('statement_timeout', ${String(PLACES_ACROSS_TIMEOUT_MS)}, true),
					set_config('max_parallel_workers_per_gather', '0', true)
			`;
			return placesNamed(
				tx,
				countries,
				where,
				{ hint: departmentHint ?? null },
				10 * countries.length,
			);
		});
	} catch {
		// Cancelled by the timeout (or the database is unreachable): no other market knows it.
		return found;
	}
	for (const { country, ...place } of rows) {
		const places = found.get(country) ?? [];
		if (places.length < 10) places.push(place);
		found.set(country, places);
	}
	for (const [country, places] of found) found.set(country, placesMeant(places, country));
	return found;
}

/**
 * The places of care (current sites) in each of some places of a market, their arrondissements
 * included, by place id: what tells the homonyms of a main city apart when its places carry no
 * population (Vilnius the capital, the village Vilnius).
 */
export async function placeSiteCounts(
	country: string,
	placeIds: readonly number[],
): Promise<Map<number, number>> {
	if (placeIds.length === 0) return new Map();
	const ids = [...placeIds];
	const rows = await getSql()<{ id: number; sites: number }[]>`
		WITH targets AS (
			SELECT p.id, p.id AS target FROM directory.places p
			WHERE p.country = ${country} AND p.id = ANY (${ids}::integer[])
			UNION ALL
			SELECT p.id, p.parent_id AS target FROM directory.places p
			WHERE p.country = ${country} AND p.parent_id = ANY (${ids}::integer[])
		)
		SELECT t.target AS id, count(s.id)::integer AS sites
		FROM targets t
		JOIN directory.sites s ON s.place_id = t.id AND s.removed_at IS NULL
		GROUP BY t.target
	`;
	return new Map(rows.map((row) => [Number(row.id), Number(row.sites)]));
}

export type LandingTarget = { listingSlug: string; deptSlug: string; communeSlug?: string };

/**
 * The listing page of a listing slug in a place of a market, when it exists. The
 * Paris and Wien communes' listings are their department pages.
 */
export async function landingTarget(
	listingSlug: string,
	place: PlaceSuggestion,
	country = "FR",
): Promise<LandingTarget | null> {
	const sql = getSql();
	// A region with pages (London, Lazio, Ticino): its listing page, which links to its places.
	if (place.kind === "region") {
		if (!REGION_LISTING_MARKETS.has(country)) return null;
		const [row] = await sql<{ key: string }[]>`
			SELECT key FROM directory.landing_pages
			WHERE key = ${`${listingSlug}:${place.id}`} AND practitioner_count > 0
		`;
		return row ? { listingSlug, deptSlug: place.slug } : null;
	}
	if (!place.departmentSlug) return null;
	const isParis = place.kind === "commune" && isDepartmentCity(country, place.code);
	let placeId = place.id;
	if (isParis || place.kind === "department") {
		const [department] = await sql<{ id: number }[]>`
			SELECT id FROM directory.places
			WHERE country = ${country} AND kind = 'department' AND code = ${place.departmentCode}
		`;
		if (!department) return null;
		placeId = department.id;
	}
	const [row] = await sql<{ key: string }[]>`
		SELECT key FROM directory.landing_pages
		WHERE key = ${`${listingSlug}:${placeId}`} AND practitioner_count > 0
	`;
	if (!row) return null;
	return isParis || place.kind === "department"
		? { listingSlug, deptSlug: place.departmentSlug }
		: { listingSlug, deptSlug: place.departmentSlug, communeSlug: place.slug };
}

/**
 * The listing page of a listing slug in the department of a place of a market, when it lists
 * someone: where a search for a place with no listing of its own goes (Limassol's hospital is
 * in Kato Polemidia, on the Limassol district's page). Null for a department, a department city
 * (Paris, Wien: their page is the department's, `landingTarget` already looked) and a place
 * without a department. One lookup of the read model's key, as `landingTarget`'s.
 */
export async function departmentLandingTarget(
	listingSlug: string,
	place: PlaceSuggestion,
	country = "FR",
): Promise<LandingTarget | null> {
	if (!place.departmentSlug || !place.departmentCode || place.kind === "department") return null;
	if (place.kind === "commune" && isDepartmentCity(country, place.code)) return null;
	const [row] = await getSql()<{ key: string }[]>`
		SELECT lp.key FROM directory.places d
		JOIN directory.landing_pages lp ON lp.key = ${`${listingSlug}:`} || d.id::text
		WHERE d.country = ${country} AND d.kind = 'department' AND d.code = ${place.departmentCode}
			AND lp.practitioner_count > 0
		LIMIT 1
	`;
	return row ? { listingSlug, deptSlug: place.departmentSlug } : null;
}

/** A place listing a kind near a place that lists none: its listing page and how many it lists. */
export type NearbyListing = {
	id: number;
	name: string;
	slug: string;
	departmentSlug: string;
	practitionerCount: number;
};

/**
 * What a search for a kind of care in a place that lists none of it offers instead (#347): the
 * listing page of the place's department, with its count, and up to `limit` places of that
 * department that list the kind, nearest first (by their centres; the largest first where a
 * place has none). Null when the department lists none of it either (`departmentLandingTarget`).
 * The places are the department's communes and arrondissements, each probed by its listing key.
 */
export async function listingAround(
	listingSlug: string,
	place: PlaceSuggestion,
	country = "FR",
	limit = 5,
): Promise<{
	department: { name: string; slug: string; code: string; practitionerCount: number };
	nearest: NearbyListing[];
} | null> {
	if (!place.departmentSlug || !place.departmentCode || place.kind === "department") return null;
	if (place.kind === "commune" && isDepartmentCity(country, place.code)) return null;
	const sql = getSql();
	const [department] = await sql<
		{ name: string; slug: string; code: string; practitionerCount: number }[]
	>`
		SELECT d.name, d.slug, d.code, lp.practitioner_count AS "practitionerCount"
		FROM directory.places d
		JOIN directory.landing_pages lp ON lp.key = ${`${listingSlug}:`} || d.id::text
		WHERE d.country = ${country} AND d.kind = 'department' AND d.code = ${place.departmentCode}
			AND d.removed_at IS NULL AND lp.practitioner_count > 0
		LIMIT 1
	`;
	if (!department) return null;
	const nearest = await sql<NearbyListing[]>`
		SELECT p.id, p.name, p.slug, ${department.slug}::text AS "departmentSlug",
			lp.practitioner_count AS "practitionerCount"
		FROM directory.places here
		JOIN directory.places p ON p.country = here.country AND p.department_code = here.department_code
			AND p.kind IN ('commune', 'arrondissement') AND p.removed_at IS NULL AND p.id <> here.id
		JOIN directory.landing_pages lp ON lp.key = ${`${listingSlug}:`} || p.id::text
			AND lp.practitioner_count > 0
		WHERE here.id = ${place.id}
		ORDER BY ST_Distance(p.centroid, here.centroid) NULLS LAST, lp.practitioner_count DESC, p.id
		LIMIT ${limit}
	`;
	return {
		department: { ...department, practitionerCount: Number(department.practitionerCount) },
		nearest: nearest.map((row) => ({
			...row,
			id: Number(row.id),
			practitionerCount: Number(row.practitionerCount),
		})),
	};
}

/** True when the market-wide hub of a listing slug exists. */
export async function listingHubExists(listingSlug: string, country = "FR"): Promise<boolean> {
	const [row] = await getSql()<{ key: string }[]>`
		SELECT key FROM directory.landing_pages
		WHERE key = ${`${listingSlug}:${country.toLowerCase()}`}
	`;
	return Boolean(row);
}

/** Canonical page slug of an RPPS number, when the practitioner has a public page. */
export async function practitionerSlugByRpps(rpps: string): Promise<string | null> {
	const [row] = await getSql()<{ slug: string }[]>`
		SELECT pg.slug
		FROM directory.practitioners p
		JOIN directory.practitioner_pages pg ON pg.practitioner_id = p.id
		WHERE p.country = 'FR' AND p.id_scheme = 'RPPS' AND p.national_id = ${rpps}
	`;
	return row?.slug ?? null;
}

export type SearchResult = PractitionerSuggestion & {
	practiceKind: string | null;
	/** The place shown is inside the searched place (always, when one was given). */
	inPlace: boolean;
	/** The place shown: what its owner states of it is read by it. */
	siteId: number | null;
	siteName: string | null;
	/**
	 * E.164 phone of the place shown, when the registry publishes one and the page's owner has not
	 * hidden it (`OWNER_SHOWS_PHONE`).
	 */
	phone: string | null;
	/** `switchboard` when the number is shared by many practitioners. */
	phoneKind: string | null;
	/** Establishment page of the place shown (FINESS establishments only). */
	establishmentSlug: string | null;
	addressLine: string | null;
	postcode: string | null;
	lat: number | null;
	lon: number | null;
	/** Metres from the "near me" point, when searching near the visitor. */
	distance: number | null;
	/** Next free online slot (bookable practitioners only) and the time zone it is read in. */
	nextFreeAt: Date | null;
	bookingTimeZone: string | null;
	/**
	 * Slovenia: whether the doctor takes new patients, as the insurer's list says; null elsewhere
	 * and when no list says.
	 */
	acceptsNewPatients: boolean | null;
};

export const SEARCH_PAGE_SIZE = 20;

/** Who a search lists. The filters combine. */
export type PractitionerSearch = {
	/** Market searched (`FR` by default). */
	country?: string;
	name?: string;
	listingSlug?: string;
	placeId?: number;
	/** The place's kind: a region's practitioners are those of its departments. */
	placeKind?: PlaceSuggestion["kind"];
	/** Places of care: the practitioners who work at one of them (`practiceSitesNamed`). */
	siteIds?: readonly number[];
	near?: { lat: number; lon: number };
};

/** The search documents `sd` a search is about, place included, whatever they state. */
async function searchScope(sql: Sql, input: PractitionerSearch) {
	const country = input.country ?? "FR";
	const name = input.name?.trim() || null;
	const listingSlug = input.listingSlug ?? (name ? strictSwedishListing(name, country) : null);
	const placeId = input.placeId ?? null;
	const siteIds = input.siteIds ? [...input.siteIds] : null;
	// A region (London): any of its departments, which every search document of a place of care
	// there carries (`place_ids`, 0036); one lookup of its departments first.
	const regionAreas =
		placeId && input.placeKind === "region"
			? (
					await sql<{ id: number }[]>`
						SELECT d.id FROM directory.places r
						JOIN directory.places d ON d.country = r.country AND d.kind = 'department'
							AND d.region_code = r.code AND d.removed_at IS NULL
						WHERE r.id = ${placeId} AND r.kind = 'region'
					`
				).map((row) => Number(row.id))
			: null;
	const byName = name
		? nameMatch(sql, nameQueriesOf(name, country as MarketCountry), sql`sd.name_norm`, {
				facility: documentNamesFacility(sql),
			})
		: null;
	const matches = sql`sd.indexable AND ${documentInMarket(sql, country)}
		${byName ? sql`AND ${byName.where}` : sql``}
		${listingSlug ? sql`AND sd.listing_slug = ${listingSlug}` : sql``}
		${
			siteIds
				? sql`AND sd.practitioner_id IN (
					SELECT a.practitioner_id FROM directory.activities a
					WHERE a.site_id = ANY (${siteIds}::integer[]) AND a.removed_at IS NULL
						AND NOT a.hidden)`
				: sql``
		}
		${
			regionAreas
				? sql`AND sd.place_ids && ${regionAreas}::integer[]`
				: placeId
					? sql`AND sd.place_ids @> ARRAY[${placeId}]::integer[]`
					: sql``
		}
		${input.near ? sql`AND sd.location IS NOT NULL` : sql``}`;
	return { country, name, byName, placeId, siteIds, matches };
}

/** The condition that a place `pl` lies in the place `target`: itself, its city, its area. */
const placeInTarget = (sql: Sql) => sql`(pl.id = target.id OR pl.parent_id = target.id
	OR (target.kind = 'department' AND pl.department_code = target.code)
	OR (target.kind = 'region' AND pl.country = target.country AND pl.region_code = target.code))`;

/** The condition that a site `s` is one the search is about: in its place, among its sites. */
const siteSearched = (sql: Sql, placeId: number | null, siteIds: readonly number[] | null) =>
	sql`${
		placeId
			? sql`AND EXISTS (
				SELECT 1 FROM directory.places pl
				JOIN directory.places target ON target.id = ${placeId}
				WHERE pl.id = s.place_id AND ${placeInTarget(sql)})`
			: sql``
	} ${siteIds ? sql`AND s.id = ANY (${[...siteIds]}::integer[])` : sql``}`;

/**
 * How many practitioners of a search say whether they take new patients, yes or no, at a place it
 * is about: a filter on it is honest only with that number beside it. Read from the statements,
 * few, never from the documents.
 */
export async function countNewPatientsStated(
	input: PractitionerSearch & { nowMs: number },
): Promise<number> {
	const sql = getSql();
	const { placeId, siteIds, matches } = await searchScope(sql, input);
	const [row] = await sql<{ stated: number }[]>`
		SELECT count(*)::integer AS stated FROM directory.search_docs sd
		WHERE sd.practitioner_id IN (
			SELECT n.practitioner_id FROM ${shownPlaces(sql)}
			JOIN directory.practitioner_new_patients n ON n.practitioner_id = p.id AND n.site_id = s.id
			WHERE ${stillShown(sql, input.nowMs)} ${siteSearched(sql, placeId, siteIds)}
		) AND ${matches}
	`;
	return row?.stated ?? 0;
}

/** The place a practitioner `sd` takes new patients at, of those the search is about, if any. */
function takingNewPatients(
	sql: Sql,
	country: string,
	placeId: number | null,
	siteIds: readonly number[] | null,
) {
	const found = sql`SELECT true AS found, s.id AS site_id, a.practice_kind, s.location`;
	const first = sql`${siteSearched(sql, placeId, siteIds)}
		ORDER BY a.is_primary DESC, a.id
		LIMIT 1`;
	return publishesNewPatients(country)
		? sql`${found} FROM directory.activities a
			JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
			WHERE a.practitioner_id = sd.practitioner_id AND a.removed_at IS NULL AND NOT a.hidden
				AND a.mode_code = 'accepting' ${first}`
		: sql`${found} FROM ${shownPlaces(sql)}
			JOIN directory.practitioner_new_patients n ON n.practitioner_id = p.id AND n.site_id = s.id
			WHERE p.id = sd.practitioner_id AND n.status = 'open'
				AND ${stillShown(sql, Date.now())} ${first}`;
}

/**
 * One page of results: a name (`nameMatch`), a listing slug, a place (any of the practitioner's
 * places, its arrondissement's city or its department), the places of care a name names
 * (`siteIds`, `practiceSitesNamed`: the practitioners who work there). Ordered by distance near a
 * point, else by name similarity, else alphabetically. Returns one extra row to tell whether a
 * next page exists.
 *
 * `newPatients` keeps those who take new patients at a place the search is about, as its owner
 * says (in Slovenia, as the insurer's list says): that place is the one shown, and the one the
 * distance is measured to.
 *
 * The page's rows are chosen first, on the search documents alone (and their place of practice
 * in the place searched, which filters them); only those rows then read the place they show and
 * their next free time (#288): a common name ("Anna", every Anna of France) used to join a place
 * of care to each of its thousands of matches before keeping twenty-one.
 */
export async function searchPractitioners(
	input: PractitionerSearch & { newPatients?: boolean; page: number },
): Promise<{ results: SearchResult[]; hasNext: boolean }> {
	const sql = getSql();
	const { country, name, byName, placeId, siteIds, matches } = await searchScope(sql, input);
	const taking = input.newPatients ? takingNewPatients(sql, country, placeId, siteIds) : null;
	const point = input.near
		? sql`ST_SetSRID(ST_MakePoint(${input.near.lon}, ${input.near.lat}), 4326)::geography`
		: null;
	const location = taking ? sql`local.location` : sql`sd.location`;
	// Over the documents, then again over the page's rows (`sd` in both).
	const order = (located: PendingQuery<Row[]>) =>
		point
			? sql`${located} <-> ${point}, sd.practitioner_id`
			: byName && name
				? sql`${documentKindNamedRank(sql, name, country)}, ${byName.order}, ${documentKindRank(sql)},
					${byName.rest}, sd.practitioner_id`
				: sql`sd.name_norm, sd.practitioner_id`;
	const offset = (input.page - 1) * SEARCH_PAGE_SIZE;
	const online = bookingEnabled() && countryAdapter(country).features.booking;
	const rows = await sql<SearchResult[]>`
		SELECT sd.practitioner_id AS id, sd.payload->>'slug' AS slug,
			sd.payload->>'titleCode' AS "titleCode", sd.payload->>'civilityCode' AS "civilityCode",
			sd.payload->>'firstName' AS "firstName", sd.payload->>'lastName' AS "lastName",
			sd.listing_slug AS "listingSlug",
			shown.place_name AS "placeName", shown.practice_kind AS "practiceKind",
			coalesce(sd.local_found, false) AS "inPlace",
			shown.id AS "siteId", shown.name AS "siteName", shown.address_line AS "addressLine", shown.postcode,
			-- Unless the page's owner hid it, as the page itself does.
			CASE WHEN shown.shows_phone THEN shown.phone END AS phone,
			CASE WHEN shown.shows_phone THEN shown.phone_kind END AS "phoneKind",
			shown.slug AS "establishmentSlug",
			ST_Y(coalesce(shown.location, sd.location)::geometry) AS lat,
			ST_X(coalesce(shown.location, sd.location)::geometry) AS lon,
			${point ? sql`ST_Distance(sd.location, ${point})` : sql`NULL::float8`} AS distance,
			booking.next_free_at AS "nextFreeAt", booking.time_zone AS "bookingTimeZone",
			${
				publishesNewPatients(country)
					? sql.unsafe(LISTED_AS_TAKING_NEW_PATIENTS("sd.practitioner_id"))
					: sql`NULL::boolean`
			} AS "acceptsNewPatients"
		FROM (
			SELECT sd.practitioner_id, sd.payload, sd.listing_slug, ${location} AS location, sd.name_norm,
				local.found AS local_found, local.site_id AS local_site_id,
				local.practice_kind AS local_practice_kind
			FROM directory.search_docs sd
			-- With a place, the practitioner's place of practice there. Without one, none: a generic
			-- plan would otherwise look one up for every row before finding no place (#288).
			${
				taking
					? sql`JOIN LATERAL (${taking}) local ON true`
					: placeId
						? sql`LEFT JOIN LATERAL (
						SELECT true AS found, s.id AS site_id, a.practice_kind
						FROM directory.activities a
						JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
						JOIN directory.places pl ON pl.id = s.place_id
						JOIN directory.places target ON target.id = ${placeId}
						WHERE a.practitioner_id = sd.practitioner_id AND a.removed_at IS NULL AND NOT a.hidden
							AND a.practice_kind IN ('office', 'health_center', 'hospital', 'locum')
							AND ${placeInTarget(sql)}
						ORDER BY a.is_primary DESC, a.id
						LIMIT 1
					) local ON true`
						: sql`LEFT JOIN LATERAL (
						SELECT NULL::boolean AS found, NULL::integer AS site_id, NULL::text AS practice_kind
					) local ON true`
			}
			WHERE ${matches}
				${placeId ? sql`AND local.found` : sql``}
				${taking && point ? sql`AND local.location IS NOT NULL` : sql``}
				${
					// The few who say so first: the place they say it of is then looked up for them only.
					taking && !publishesNewPatients(country)
						? sql`AND sd.practitioner_id IN (
							SELECT practitioner_id FROM directory.practitioner_new_patients WHERE status = 'open')`
						: sql``
				}
			ORDER BY ${order(location)}
			LIMIT ${SEARCH_PAGE_SIZE + 1} OFFSET ${offset}
		) sd
		-- The place printed: that one, else the primary place of the read model.
		LEFT JOIN LATERAL (
			SELECT s.id, s.name, coalesce(s.geo_address_line, s.address_line) AS address_line, s.postcode,
				-- The town the address writes, as the page prints it (a post office, a settlement, a
				-- woonplaats, a post town), else its municipality.
				directory.address_town(s.country_code, s.commune_label, pl.name) AS place_name,
				-- Without a registry phone, the practitioner's Ameli phone at that address (#290), as
				-- their page shows it.
				coalesce(s.phone, ameli.phone) AS phone,
				CASE WHEN s.phone IS NULL AND ameli.phone IS NOT NULL THEN 'direct' ELSE s.phone_kind END
					AS phone_kind,
				${sql.unsafe(OWNER_SHOWS_PHONE("sd.practitioner_id"))} AS shows_phone,
				s.slug, s.location,
				coalesce(sd.local_practice_kind, sd.payload->'site'->>'practiceKind') AS practice_kind
			FROM directory.sites s
			LEFT JOIN directory.places pl ON pl.id = s.place_id
			LEFT JOIN LATERAL (
				SELECT x.ameli_phone AS phone FROM directory.activities x
				WHERE s.phone IS NULL AND x.practitioner_id = sd.practitioner_id AND x.site_id = s.id
					AND x.removed_at IS NULL AND NOT x.hidden AND x.ameli_phone IS NOT NULL
				ORDER BY x.id
				LIMIT 1
			) ameli ON true
			WHERE s.id = coalesce(sd.local_site_id, (sd.payload->'site'->>'id')::integer)
		) shown ON true
		-- Online booking: the denormalized next free time, when an agenda is open.
		${
			online
				? sql`LEFT JOIN LATERAL (
					SELECT p.next_free_at, c.time_zone
					FROM directory.practitioners p
					JOIN care.calendars c ON c.practitioner_id = p.id AND c.status = 'open'
					WHERE p.id = sd.practitioner_id AND p.next_free_at IS NOT NULL
					ORDER BY c.created_at
					LIMIT 1
				) booking ON true`
				: sql`LEFT JOIN LATERAL (
					SELECT NULL::timestamptz AS next_free_at, NULL::text AS time_zone
				) booking ON true`
		}
		ORDER BY ${order(sql`sd.location`)}
	`;
	return {
		results: rows.slice(0, SEARCH_PAGE_SIZE).map((row) => ({
			...row,
			siteName: label(row.siteName),
			addressLine: label(row.addressLine),
			lat: row.lat === null ? null : Number(row.lat),
			lon: row.lon === null ? null : Number(row.lon),
			distance: row.distance === null ? null : Number(row.distance),
			nextFreeAt: row.nextFreeAt ? new Date(row.nextFreeAt) : null,
		})),
		hasNext: rows.length > SEARCH_PAGE_SIZE,
	};
}

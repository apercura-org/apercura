import { localizedPlaceName, slugifyDe } from "@apercura/core";
import {
	AT_STATES,
	GB_LONDON_REGION,
	GOTLAND_MUNICIPALITY,
	HELSINKI_CODE,
	LT_CITY_MUNICIPALITIES,
	LV_STATE_CITIES,
	OSLO_MUNICIPALITY,
	PRAGUE_CODE,
} from "@apercura/core/country";
import { CATALOG_LANGUAGES, type Locale, marketOf } from "~/i18n/locales";
import type { PlaceRef } from "~/server/queries/types";
import { placeForms } from "./place-forms";
import type { PlaceRef as FormsRef } from "./place-ref";

/**
 * Cities whose page is their department's, by market: Paris (INSEE 75056, department 75),
 * Wien (Statistik Austria 90001, Bundesland 9), Praha (RÚIAN 554782, district CZ0100), Oslo
 * (municipality 0301, county 03, the only municipality of its county), Helsinki (Statistics
 * Finland 091, which organises its own health care: department 90) and Gotland (municipality
 * 0980, the only municipality of Gotlands län). Their districts list under
 * the department page, and the city itself has no listing or hub page.
 */
export const CITY_IS_DEPARTMENT: Readonly<Record<string, string>> = {
	FR: "75056",
	AT: "90001",
	CZ: PRAGUE_CODE,
	NO: OSLO_MUNICIPALITY,
	FI: HELSINKI_CODE,
	SE: GOTLAND_MUNICIPALITY,
};

/**
 * Germany's kreisfreie Städte: a city that is a Kreis of its own (München, Berlin, Hamburg) is
 * the Gemeinde whose official code is its Kreis's followed by `000` (`09162000`, `11000000`).
 * Its Kreis is its department, so its city page is the Kreis's page, like Paris's.
 */
const DE_KREISFREIE_STADT = /^\d{5}000$/;

/**
 * Estonia's towns that are a municipality of their own (Keila, Loksa, Maardu, Narva, Rakvere,
 * Sillamäe, Viljandi, Võru): the town is the municipality's only settlement and has its EHAK
 * code, so its page is the municipality's, like Paris's. Tallinn's, Tartu's and the other
 * towns' municipalities hold several settlements, each a page of its own.
 */
export const EE_TOWN_MUNICIPALITIES: ReadonlySet<string> = new Set([
	"0296",
	"0424",
	"0446",
	"0511",
	"0663",
	"0736",
	"0897",
	"0919",
]);

/** The codes of {@link EE_TOWN_MUNICIPALITIES} as an SQL list (`'0296', '0424'…`). */
export const EE_TOWN_CODES = [...EE_TOWN_MUNICIPALITIES].map((code) => `'${code}'`).join(", ");

/**
 *
 * Poland's cities with powiat rights (miasta na prawach powiatu: Kraków, Warszawa, Legnica): a
 * city that is a powiat of its own is the gmina of a powiat numbered from 61 (`1261011`,
 * `1465011`). Its powiat is its department, so its city page is the powiat's page, like Paris's.
 */
const PL_CITY_POWIAT = /^\d{2}[6-9]\d{4}$/;

/**
 * Lithuania's cities that are a municipality of their own (Vilnius, Kaunas, Klaipėda…), by their
 * Address Register settlement code: the city's page is its municipality's, like Paris's.
 */
const LT_CITY_CODES: readonly string[] = Object.keys(LT_CITY_MUNICIPALITIES);

/**
 * Latvia's seven state cities (valstspilsētas: Rīga, Daugavpils…): a territory of their own, so a
 * department, and a town, so a commune of that department under the same ATVK code. Their city
 * page is the department's, like Paris's.
 */
const LV_CITY_CODES: ReadonlySet<string> = new Set(LV_STATE_CITIES);

/**
 * True for the city that is its own department page (Paris, Wien, Praha, a kreisfreie Stadt, an
 * Estonian town that is a municipality, a
 * Polish city with powiat rights, a Lithuanian city municipality's city, a Latvian state city). `code` is a commune's.
 */
export function isDepartmentCity(country: string, code: string): boolean {
	if (country === "DE") return DE_KREISFREIE_STADT.test(code);
	if (country === "EE") return EE_TOWN_MUNICIPALITIES.has(code);
	if (country === "PL") return PL_CITY_POWIAT.test(code);
	if (country === "LT") return LT_CITY_CODES.includes(code);
	if (country === "LV") return LV_CITY_CODES.has(code);
	return CITY_IS_DEPARTMENT[country] === code;
}

/**
 * SQL condition excluding the department cities of every market for the place alias `p`
 * (a plain string, no parameters: the codes are constants): Paris, Wien, Praha, Germany's
 * kreisfreie Städte and Estonia's towns that are a municipality and Poland's cities with powiat rights, and Lithuania's city municipalities' cities.
 */
export const NOT_DEPARTMENT_CITY = (alias: string) =>
	[
		...Object.entries(CITY_IS_DEPARTMENT).map(
			([country, code]) => `NOT (${alias}.country = '${country}' AND ${alias}.code = '${code}')`,
		),
		`NOT (${alias}.country = 'DE' AND ${alias}.code LIKE '_____000')`,
		// The town and its municipality share a code: only the town (a commune) is left out.
		`NOT (${alias}.country = 'EE' AND ${alias}.kind = 'commune' AND ${alias}.code IN (${EE_TOWN_CODES}))`,
		`NOT (${alias}.country = 'PL' AND ${alias}.kind = 'commune' AND substr(${alias}.code, 3, 1) IN ('6', '7', '8', '9'))`,
		`NOT (${alias}.country = 'LT' AND ${alias}.code IN (${LT_CITY_CODES.map((code) => `'${code}'`).join(", ")}))`,
		`NOT (${alias}.country = 'LV' AND ${alias}.kind = 'commune' AND ${alias}.code IN (${[...LV_CITY_CODES].map((code) => `'${code}'`).join(", ")}))`,
	].join(" AND ");

/**
 * Markets whose regions have listing and hub pages of their own: the United Kingdom (migration
 * 0026), Italy (0028), whose health service is run by its regions, and Switzerland, whose
 * cantons run theirs (`/ch/spital/zuerich`, above the districts' and the communes' pages),
 * Poland, whose sixteen voivodeships each have their branch of the National Health Fund
 * (`/pl/szpitale/malopolskie`, migration 0030), and Lithuania, whose ten counties are how people
 * group its municipalities (`/lt/ligonines/vilniaus-apskritis`).
 * France's regions group its departments on the directory page only.
 */
export const REGION_LISTING_MARKETS: ReadonlySet<string> = new Set(["GB", "IT", "CH", "PL", "LT"]);

/**
 * Regions that are a city, by market: a search for the city's name means the region, whose
 * listing pages list the whole city and link to its parts. London (ONS `E12000007`) is 33 local
 * authorities, and its one town of OS Open Names lies in Westminster: "London" lands on the
 * region, not on Westminster's town. Only a market whose regions have pages
 * (`REGION_LISTING_MARKETS`) can have one.
 */
export const CITY_IS_REGION: Readonly<Record<string, string>> = { GB: GB_LONDON_REGION };

/** True for a region that is a city (`CITY_IS_REGION`: London). `code` is the region's. */
export function isRegionCity(country: string, code: string): boolean {
	return CITY_IS_REGION[country] === code;
}

/** Slugs of the Austrian Bundesländer (`wien`, `steiermark`, `niederoesterreich`…). */
export const AT_STATE_SLUGS: ReadonlySet<string> = new Set(
	Object.values(AT_STATES).map((name) => slugifyDe(name)),
);

/**
 * A department slug of the market, checked before any database access. France:
 * `{code}-{name}` (2 or 3 digits, or 2a/2b for Corsica). Austria: the slug of one of
 * the nine Bundesländer. The United Kingdom: the slug of a local authority or of a
 * region (England's regions and the other nations list in the same slot), never only
 * digits. Czechia: the slug of a district (okres, `brno-mesto`, `praha`). Spain: the slug of a
 * province (`madrid`, `barcelona`). Italy: the slug of a province or of a region (`roma`,
 * `lazio`). Germany: the slug of a Kreis (`landkreis-muenchen`, `berlin`). Switzerland: the slug of a district or of a canton (`bezirk-zuerich`, `zuerich`). Slovenia: the slug of a
 * statistical region (`osrednjeslovenska`, `obalno-kraska`).
 * `lazio`). Germany: the slug of a Kreis (`landkreis-muenchen`, `berlin`). Switzerland: the slug of a district or of a canton (`bezirk-zuerich`, `zuerich`). Estonia: the slug of a municipality (`tallinn`,
 * `tartu-linn`, `rae-vald`). Poland: the slug of a powiat or of a voivodeship (`powiat-krakowski`, `krakow`, `malopolskie`). Norway: the slug of a county (`vestland`, `trondelag`). Ireland: the slug of a county (`cork`, `dublin`). Finland: the slug of a wellbeing services county (`pirkanmaan-hyvinvointialue`, `helsinki`).
 * Lithuania: the slug of a municipality or of a county (`vilniaus-miesto-savivaldybe`,
 * `vilniaus-apskritis`). Cyprus: the slug of a district (`eparchia-lefkosias`). Sweden: the slug of a county
 * (`stockholms-lan`, `skane-lan`). Malta: the slug of a district (`northern-harbour`, `gozo-and-comino`). The
 * Netherlands: the slug of a province (`noord-holland`, `fryslan`). Belgium: the slug of a province or of
 * the Brussels-Capital Region (`oost-vlaanderen`, `liege`). Slovakia: the slug of a district (`zvolen`,
 * `dunajska-streda`).
 */
export function isDepartmentSlug(slug: string, country = "FR"): boolean {
	if (country === "AT") return AT_STATE_SLUGS.has(slug);
	if (
		country === "GB" ||
		country === "CZ" ||
		country === "ES" ||
		country === "IT" ||
		country === "DE" ||
		country === "CH" ||
		country === "EE" ||
		country === "PL" ||
		country === "NO" ||
		country === "IE" ||
		country === "FI" ||
		country === "LT" ||
		country === "SI" ||
		country === "CY" ||
		country === "LV" ||
		country === "SE" ||
		country === "MT" ||
		country === "HR" ||
		country === "NL" ||
		country === "BE" ||
		country === "DK" ||
		country === "SK" ||
		country === "IS"
	) {
		return isPlaceSlug(slug);
	}
	return /^(?:\d{2,3}|2[ab])-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

/** A commune or arrondissement slug: lowercase words, never only digits (those are page numbers). */
export function isPlaceSlug(slug: string): boolean {
	return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !/^\d+$/.test(slug);
}

/**
 * Name of a place with its department code, so homonyms read apart
 * ("Saint-Denis (974)", "Rhône (69)"). Arrondissements already say their city.
 * Austrian and UK places carry no code: nobody knows a Bundesland or Gemeinde by its
 * Statistik Austria number, nor a local authority by its ONS code, nor a Czech district or
 * municipality by its NUTS or RÚIAN code, nor a Spanish province or municipality by its INE
 * code, nor an Italian province or comune by its ISTAT code, nor a German Kreis or Gemeinde by
 * its AGS, nor an Estonian municipality or settlement by its EHAK code, nor a Norwegian county or
 * municipality by its number, nor an Irish county or town by its Tailte Éireann or CSO
 * code, nor a Cypriot district, municipality or community by its CYSTAT code, nor a Swedish county or municipality by its SCB code, nor a Maltese district or locality by its NSO code, and Vienna's and Prague's
 * districts say their city
 * ("Wien-Alsergrund", "Praha 8").
 *
 * With the page's `locale`, the name is the one the page's language gives the place where its
 * market names it in each of its languages (`placeName`: Belgium's provinces, Switzerland's
 * cantons).
 */
export function placeLabel(
	place: Pick<PlaceRef, "kind" | "code" | "name" | "departmentCode">,
	country = "FR",
	locale?: Locale,
): string {
	const name = locale ? placeName(place, locale) : place.name;
	if (country !== "FR") return name;
	if (place.kind === "department") return `${name} (${place.code})`;
	if (place.kind === "arrondissement" || !place.departmentCode) return name;
	return `${name} (${place.departmentCode})`;
}

/**
 * A place's name in the page's language (#280): a Belgian province, the Brussels-Capital Region
 * and its municipalities in Dutch on `/be` and in French on `/be-fr` (`Luik`, `Flandre orientale`,
 * `Elsene`), a Swiss canton in the language of `/ch`, `/ch-fr` or `/ch-it` (`Genf`, `Genève`,
 * `Ginevra`), as their URL slugs are; every other place under its one stored name.
 */
export function placeName(place: Pick<PlaceRef, "kind" | "code" | "name">, locale: Locale): string {
	return localizedPlaceName(marketOf(locale), locale.split("-")[0] ?? locale, place);
}

/**
 * Markets whose listing and hub texts take the place with its preposition (`Listing.placeIn`),
 * because a province and its chief town share a name: "Maisons de repos dans la province de
 * Liège" (174) and "Maisons de repos à Liège" (31), "Woonzorgcentra in de provincie Luik".
 */
const PLACE_PHRASE_MARKETS: ReadonlySet<string> = new Set(["BE"]);

/** `Listing.placeIn`'s values: next-intl's translator of that one message. */
// biome-ignore lint/suspicious/noExplicitAny: next-intl's translators type their keys strictly.
type PlaceInTranslator = (key: "placeIn", values: any) => string;

/**
 * A place as the texts take it: `place` alone ("Puy-de-Dôme (63)"), and, for the catalogs that
 * write the preposition with the place (French, Italian, German and English: `~/lib/place-forms`),
 * `placeAt` with its preposition of place ("dans le Puy-de-Dôme (63)", "au Mans (72)", "in
 * Toscana", "im Landkreis München", "in the North East") and `placeOf` with its preposition of
 * belonging ("du Puy-de-Dôme (63)", "della Toscana", "vom Landkreis München", "of the North
 * East"). Every other catalog reads `place` only: there both forms are the place itself.
 */
export type PlaceText = { place: string; placeAt: string; placeOf: string };

/** True for a locale whose catalog is French (`fr`, `fr-CH`, `fr-BE`). */
function readsFrench(locale: Locale): boolean {
	return CATALOG_LANGUAGES[locale] === "fr";
}

/**
 * A place's label as the texts take it (`PlaceText`). `place` says what it names, when known
 * (a French department, an Italian region, a Swiss canton, a German Kreis take their article);
 * without it, the label reads as a town's ("Le Mans", a typed "le havre", a practitioner's
 * locality).
 */
export function placeText(
	label: string,
	locale: Locale,
	place?: Omit<FormsRef, "country"> | null,
): PlaceText {
	const ref = place ? { kind: place.kind, code: place.code, country: marketOf(locale) } : null;
	const forms = placeForms(CATALOG_LANGUAGES[locale], label, ref);
	return { place: label, placeAt: forms.at, placeOf: forms.of };
}

/** A `PlaceText` under the names of the search's texts (`{where}`, `{whereAt}`, `{whereOf}`). */
export function asWhere(text: PlaceText): { where: string; whereAt: string; whereOf: string } {
	return { where: text.place, whereAt: text.placeAt, whereOf: text.placeOf };
}

/**
 * The place as a listing's or a hub's texts take it (`{place}`, `{placeAt}`, `{placeOf}`):
 * where its market names the kind of place in the sentence (`PLACE_PHRASE_MARKETS`), the place
 * with its preposition, which the market's texts then leave out ("Maisons de repos {place}"):
 * "dans la province de Liège", "dans la Région de Bruxelles-Capitale", "à Liège", "au Rœulx";
 * else its label (`placeText`).
 */
export function placeInText(
	place: Pick<PlaceRef, "kind" | "code" | "name" | "departmentCode">,
	locale: Locale,
	t: PlaceInTranslator,
): PlaceText {
	const country = marketOf(locale);
	if (!PLACE_PHRASE_MARKETS.has(country)) {
		return placeText(placeLabel(place, country, locale), locale, place);
	}
	const name = placeName(place, locale);
	const kind = place.kind === "department" ? "department" : "other";
	const town = placeText(name, locale);
	const phrase = t("placeIn", { kind, code: place.code, name, nameAt: town.placeAt });
	if (!readsFrench(locale)) return { place: phrase, placeAt: phrase, placeOf: phrase };
	// A province's phrase is "dans la province de Liège": of it, "de la province de Liège".
	const of = kind === "department" ? phrase.replace(/^dans /, "de ") : town.placeOf;
	return { place: phrase, placeAt: phrase, placeOf: of };
}

/**
 * A market as the texts take it (a market's hub: "Pharmacies de garde en France"): its name in
 * the page's language (`name`), and `country` its ISO code.
 */
export function countryText(name: string, country: string, locale: Locale): PlaceText {
	return placeText(name, locale, { kind: "country", code: country });
}

/**
 * What a suggested place says under its name: its department, so homonyms read apart. France
 * prints the department's code with its name ("69 · Rhône"); every other market its name alone
 * ("County Kerry", not Tailte Éireann's "70000"), for the reasons `placeLabel` gives.
 */
export function placeHint(
	place: { departmentCode: string | null; departmentName: string | null },
	country = "FR",
	locale?: Locale,
): string {
	const code = country === "FR" ? place.departmentCode : null;
	const name =
		locale && place.departmentName && place.departmentCode
			? placeName(
					{ kind: "department", code: place.departmentCode, name: place.departmentName },
					locale,
				)
			: place.departmentName;
	return [code, name].filter(Boolean).join(" · ");
}

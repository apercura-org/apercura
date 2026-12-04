/**
 * Postcodes typed in the search's "Où ?", per market: what each market recognises as one of its
 * own postcodes, in the written form its places and sites store (`411 22`, `33-390`, `LV-1050`,
 * `TR18 4EL`). Shared by the search page (`matchPlaces`) and the suggestions (`suggestPlaces`),
 * so that both read a postcode the same way. Pure functions, no I/O.
 *
 * A text is a postcode only in the market searched: `33100` is Tampere's in Finland, `75008`
 * Uppsala's in Sweden, never a French postcode there. A market whose format the text does not
 * have reads it as a place name.
 */
import { normalizeCzPostcode } from "./phone-cz";
import { IE_EIRCODE } from "./phone-ie";

/** A postcode typed in "Où ?". */
export type SearchPostcode = {
	/** Its written form, as stored: `411 22`, `33-390`, `TR18 4EL`, or an area alone: `TR18`. */
	code: string;
	/**
	 * The area of the code, when the market's postcodes have one the places can be found by: the
	 * outward code of a UK postcode (`TR18`), the routing key of an Eircode (`D02`), the letters of
	 * a Maltese postcode (`MRS`). Equal to `code` when only the area was typed.
	 */
	area?: string;
};

type PostcodeFormat = {
	/** The full postcode, in its written form, from a compact uppercase text. */
	full: (compact: string) => string | null;
	/** The area of a full postcode, and an area typed alone (written form), if any. */
	area?: { of: (code: string) => string; alone: (compact: string) => string | null };
	/** The written-form start of a postcode being typed (two characters at least), if any. */
	prefix?: (compact: string) => string | null;
};

/** `digits` digits, the first not 0 when `leadingZero` is false. */
function digitsFormat(length: number, leadingZero = true): PostcodeFormat {
	const full = new RegExp(`^${leadingZero ? "\\d" : "[1-9]"}\\d{${length - 1}}$`);
	return {
		full: (compact) => (full.test(compact) ? compact : null),
		prefix: (compact) =>
			/^\d+$/.test(compact) && compact.length >= 2 && compact.length < length ? compact : null,
	};
}

/** Digits written in groups (`411 22`, `33-390`): the groups' lengths and their separator. */
function groupedFormat(groups: [number, number], separator: string, first = /\d/): PostcodeFormat {
	const length = groups[0] + groups[1];
	const write = (digits: string) =>
		digits.length > groups[0]
			? `${digits.slice(0, groups[0])}${separator}${digits.slice(groups[0])}`
			: digits;
	return {
		full: (compact) =>
			new RegExp(`^\\d{${length}}$`).test(compact) && first.test(compact.charAt(0))
				? write(compact)
				: null,
		prefix: (compact) =>
			/^\d+$/.test(compact) && compact.length >= 2 && compact.length < length
				? write(compact)
				: null,
	};
}

/** A country letter prefix and digits (`LV-1050`, `LT-01100`); the prefix may be left out. */
function prefixedFormat(prefix: string, length: number, first = /\d/): PostcodeFormat {
	const strip = (compact: string) =>
		compact.startsWith(prefix) ? compact.slice(prefix.length) : compact;
	return {
		full: (compact) => {
			const digits = strip(compact);
			return new RegExp(`^\\d{${length}}$`).test(digits) && first.test(digits.charAt(0))
				? `${prefix}-${digits}`
				: null;
		},
		prefix: (compact) => {
			const digits = strip(compact);
			return /^\d+$/.test(digits) && digits.length >= 2 && digits.length < length
				? `${prefix}-${digits}`
				: null;
		},
	};
}

/** UK postcodes (Royal Mail): an outward code, a space, an inward code (`TR18 4EL`). */
const GB_OUTWARD = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const GB_FORMAT: PostcodeFormat = {
	full: (compact) => {
		if (compact.length < 5 || compact.length > 7) return null;
		const outward = compact.slice(0, -3);
		const inward = compact.slice(-3);
		return GB_OUTWARD.test(outward) && /^\d[A-Z]{2}$/.test(inward) ? `${outward} ${inward}` : null;
	},
	area: {
		of: (code) => code.split(" ")[0] ?? code,
		alone: (compact) => (GB_OUTWARD.test(compact) ? compact : null),
	},
};

/** Irish Eircodes: a routing key, a space, a unique identifier (`D02 X285`). */
const IE_ROUTING_KEY = /^(?:[AC-FHKNPRTV-Y]\d{2}|D6W)$/;
const IE_FORMAT: PostcodeFormat = {
	full: (compact) => {
		if (compact.length !== 7) return null;
		const eircode = `${compact.slice(0, 3)} ${compact.slice(3)}`;
		return IE_EIRCODE.test(eircode) ? eircode : null;
	},
	area: {
		of: (code) => code.slice(0, 3),
		alone: (compact) => (IE_ROUTING_KEY.test(compact) ? compact : null),
	},
};

/**
 * Maltese postcodes (MaltaPost): three letters, a space, four digits (`MRS 2202`). The letters
 * alone are not read as a postcode: three letters are as likely a word.
 */
const MT_FORMAT: PostcodeFormat = {
	full: (compact) => {
		const match = /^([A-Z]{3})(\d{4})$/.exec(compact);
		return match ? `${match[1]} ${match[2]}` : null;
	},
	area: { of: (code) => code.slice(0, 3), alone: () => null },
};

/**
 * Dutch postcodes (PostNL): four digits, the first not 0, a space and two letters (`1431 LA`).
 * The four digits alone are the postcode area (PC4) its places of care are found by; three
 * digits or fewer are the start of one being typed. The letters alone are never a postcode.
 */
const NL_FORMAT: PostcodeFormat = {
	full: (compact) => {
		const match = /^([1-9]\d{3})([A-Z]{2})$/.exec(compact);
		return match ? `${match[1]} ${match[2]}` : null;
	},
	area: {
		of: (code) => code.slice(0, 4),
		alone: (compact) => (/^[1-9]\d{3}$/.test(compact) ? compact : null),
	},
	prefix: (compact) =>
		/^[1-9]\d{1,2}$/.test(compact)
			? compact
			: /^[1-9]\d{3}[A-Z]$/.test(compact)
				? `${compact.slice(0, 4)} ${compact.slice(4)}`
				: null,
};

/** Czech postcodes (PSČ): five digits written `385 01`, the first from 1 to 7. */
const CZ_FORMAT: PostcodeFormat = {
	...groupedFormat([3, 2], " ", /[1-7]/),
	full: (compact) => normalizeCzPostcode(compact),
};

/** The postcode format of each open market. */
const FORMATS: Record<string, PostcodeFormat> = {
	FR: digitsFormat(5),
	AT: digitsFormat(4, false),
	BE: digitsFormat(4, false),
	CH: digitsFormat(4, false),
	CY: digitsFormat(4, false),
	DK: digitsFormat(4, false),
	NO: digitsFormat(4),
	SI: digitsFormat(4, false),
	HR: digitsFormat(5, false),
	DE: digitsFormat(5),
	IT: digitsFormat(5),
	ES: digitsFormat(5),
	FI: digitsFormat(5),
	EE: digitsFormat(5, false),
	SE: groupedFormat([3, 2], " ", /[1-9]/),
	PL: groupedFormat([2, 3], "-"),
	CZ: CZ_FORMAT,
	SK: groupedFormat([3, 2], " ", /[089]/),
	LV: prefixedFormat("LV", 4, /[1-5]/),
	LT: prefixedFormat("LT", 5),
	GB: GB_FORMAT,
	IE: IE_FORMAT,
	MT: MT_FORMAT,
	NL: NL_FORMAT,
	// Iceland (Pósturinn): three digits, the first not 0 (`101`, `600`); two are the start of one.
	IS: digitsFormat(3, false),
};

/**
 * The text as a postcode is compared: uppercase, without spaces, dashes or dots, and without the
 * country prefix some write before it (`SE-411 22`, `D-10117`, `FI-00100`, `CH-8001`), except
 * where the prefix is part of the code (Latvia, Lithuania).
 */
function compactOf(country: string, raw: string): string {
	// A dash between figures is Poland's form (`33-390`), not one of another market's codes.
	if (country !== "PL" && /\d\s*[-–]\s*\d/.test(raw)) return "";
	const compact = raw.toUpperCase().replace(/[\s.\-–]+/g, "");
	if (LETTER_CODES.has(country)) return compact;
	return compact.replace(new RegExp(`^(?:${country}|${country.charAt(0)})(?=\\d)`), "");
}

/** Markets whose postcodes have letters of their own (no country prefix to strip). */
const LETTER_CODES = new Set(["LV", "LT", "GB", "IE", "MT"]);

/** The postcode format of a market, if it has one (every open market does). */
function formatOf(country: string): PostcodeFormat | undefined {
	return FORMATS[country.toUpperCase()];
}

/**
 * The postcode a text typed in "Où ?" is in a market, in its written form, with its area where
 * the market's postcodes have one; null when the text is not one of that market's postcodes.
 *
 * - CH, AT, BE, NO, SI, CY, DK: four digits (`8001`, `0150`, `9000`, `2270`, `5281`, `8800`),
 *   `B-9000` too in Belgium, `DK-8800` in Denmark;
 * - FR, DE, IT, ES, FI, EE, HR: five digits (`33100`, `00184`, `10000`);
 * - SE: five digits, also written `411 22`; PL: `33-390` or `33390`; CZ: `385 01` or `38501`;
 *   SK: `974 01` or `97401`;
 * - LV: `LV-1050` or `1050`; LT: `LT-01100` or `01100`;
 * - GB: `TR18 4EL`, or its outward code alone (`TR18`);
 * - IE: an Eircode (`D02 X285`), or its routing key alone (`D02`);
 * - MT: `MRS 2202`;
 * - NL: `1431 LA` or `1431LA`, or its area alone (`1431`);
 * - IS: three digits (`101`, `600`), `IS-101` too.
 */
export function parseSearchPostcode(country: string, raw: string): SearchPostcode | null {
	const format = formatOf(country);
	if (!format) return null;
	const text = raw.trim();
	if (!text || text.length > 12) return null;
	const compact = compactOf(country.toUpperCase(), text);
	if (!/^[A-Z0-9]+$/.test(compact)) return null;
	const full = format.full(compact);
	if (full) return format.area ? { code: full, area: format.area.of(full) } : { code: full };
	const area = format.area?.alone(compact);
	return area ? { code: area, area } : null;
}

/**
 * A postcode followed by its town, as people write an address's last line and as the "Où ?"
 * suggestions fill the field (`20144 Hamburg`, `00-001 Warszawa`, `SW1A 1AA London`, `811 01
 * Bratislava`, `VLT 1000 Valletta`): the postcode, read as `parseSearchPostcode` reads it alone.
 * The town is not checked: the postcode alone names the point searched. Null when the text does
 * not start with one of the market's postcodes, or has no word after it.
 */
export function leadingSearchPostcode(country: string, raw: string): SearchPostcode | null {
	const words = raw
		.trim()
		.split(/[\s,]+/)
		.filter(Boolean);
	if (words.length < 2 || words.length > 8) return null;
	// The longest start first: `SW1A 1AA London` is SW1A 1AA, not the outward code SW1A alone.
	for (const length of [2, 1]) {
		if (words.length <= length) continue;
		const rest = words.slice(length).join(" ");
		if (!/\p{L}/u.test(rest)) continue;
		const postcode = parseSearchPostcode(country, words.slice(0, length).join(" "));
		if (postcode) return postcode;
	}
	return null;
}

/**
 * The postcode a text typed in "Où ?" names in a market: the text itself (`parseSearchPostcode`),
 * or its start when a town follows it (`leadingSearchPostcode`). Null otherwise.
 */
export function searchPostcodeOf(country: string, raw: string): SearchPostcode | null {
	return parseSearchPostcode(country, raw) ?? leadingSearchPostcode(country, raw);
}

/**
 * The codes a postcode's point may be found under in `directory.postcodes`, the most precise
 * first: the postcode itself, then, where a market's postcodes nest, the larger areas holding it.
 * A UK postcode's sector (`SW1A 1` for `SW1A 1AA`: the points are kept per sector, from
 * Code-Point Open's postcode units) then its outward code (`SW1A`); an Eircode's routing key
 * (`D02`, GeoNames publishes no more); a Maltese postcode's letters (`VLT`); a Dutch postcode's
 * four figures (`1012`).
 */
export function postcodePointCodes(country: string, postcode: SearchPostcode): string[] {
	const codes = [postcode.code];
	if (country.toUpperCase() === "GB" && postcode.area && postcode.area !== postcode.code) {
		codes.push(postcode.code.slice(0, -2));
	}
	if (postcode.area && postcode.area !== postcode.code) codes.push(postcode.area);
	return codes;
}

/**
 * The shorter starts of a postcode (or of the start of one typed) whose points stand for it when
 * the postcode itself has none: `00-001` (a post office box code, in no list) by the codes
 * starting `00-00`, then `00-0`; `20` by Hamburg's `20…` codes. Down to two figures (or letters),
 * the longest first; none for the markets whose postcodes are areas (the UK's, Ireland's, Malta's),
 * which `postcodePointCodes` widens instead.
 */
export function postcodePrefixes(country: string, code: string): string[] {
	if (["GB", "IE", "MT"].includes(country.toUpperCase())) return [];
	const prefixes: string[] = [];
	for (let length = code.length - 1; length >= 2; length--) {
		const prefix = code.slice(0, length).replace(/[\s-]+$/, "");
		// At least two figures besides a country prefix (`LV-1`, `LT-0` are too wide).
		if (prefix.replace(/^[A-Z]+-?/, "").replace(/\D/g, "").length < 2) break;
		if (!prefixes.includes(prefix)) prefixes.push(prefix);
	}
	return prefixes;
}

/** A name folded for comparison: lower case, without accents, its spaces, hyphens and commas one. */
const foldName = (name: string) =>
	name
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLocaleLowerCase("und")
		.replace(/[\s,\-–]+/gu, " ")
		.trim();

/** The words of each name a place goes by (`Alacant/Alicante`, `Biel/Bienne`: two). */
const namesOf = (name: string) =>
	name
		.split("/")
		.map((one) => foldName(one).split(" ").filter(Boolean))
		.filter((words) => words.length > 0);

/**
 * Whether two names name the same town: they start with the same word, and every word of one of
 * them is a word of the other (`Offenbach` and `Offenbach am Main`, `Reggio Calabria` and `Reggio
 * di Calabria`, `Wien, Innere Stadt` and `Wien-Innere Stadt`, `València` and `Valencia`), in any
 * of their languages. `Novi Zagreb - zapad` is no Zagreb: a district named after its city.
 */
function sameTown(a: string, b: string): boolean {
	const within = (part: string[], whole: string[]) =>
		part[0] === whole[0] && part.every((word) => whole.includes(word));
	return namesOf(a).some((one) =>
		namesOf(b).some((other) => within(one, other) || within(other, one)),
	);
}

/** A postcode with the place it is in, as the search reads it from `directory.postcodes`. */
export type PlacedPostcode = {
	/** The town its postal authority names it after (GeoNames' post office or locality). */
	town: string | null;
	/** The place `etl:postcodes` placed it in, with that place's department. */
	place: { name: string; departmentName: string | null } | null;
	/** Whether the code is the place's own: its list holds it, no other place's of its kind does. */
	ownCode: boolean;
};

/**
 * Whether the search names a postcode after its town rather than the place it is in (#378):
 * when the place is a district (or a neighbour) of the city the town names, and the code is not
 * the place's own. Zagreb's 10000 is all of Zagreb's ("10000 Zagreb", never "Gornji grad -
 * Medveščak"), Tallinn's 10111 is Tallinn's ("Tallinn", not "Kesklinna linnaosa").
 *
 * The place keeps naming the code where the code is its own (Lyon 3e for 69003, which GeoNames
 * names "Lyon"; Wien-Innere Stadt for 1010), or where either name holds the other's words: the
 * town names the place already (`Košice-Staré Mesto`, `Tartu linn`, `Offenbach am Main`), or the
 * place the town (`Praha 1` for `Praha 1-Vinohrady`, `Brno` for `Brno-Staré Brno`). Otherwise the
 * town names it when the city it starts with (`Zagreb` in `Zagreb-Sloboština`) is in the name of
 * the place's department, which is the city itself where a city is split into districts (`Grad
 * Zagreb`, `Tallinn`) or is a department of its own (`München`, `Madrid`).
 */
export function postcodeNamedByTown({ town, place, ownCode }: PlacedPostcode): boolean {
	if (!town?.trim() || !place || ownCode || !place.departmentName) return false;
	if (sameTown(town, place.name)) return false;
	// The words before its first comma, hyphen or slash (foldName trims them).
	const city = foldName(town.split(/[,\-–/]/u)[0] ?? "");
	const departments = namesOf(place.departmentName).map((words) => ` ${words.join(" ")} `);
	return city !== "" && departments.some((department) => department.includes(` ${city} `));
}

/**
 * The written-form start of a postcode of a market being typed (`331`, `411 2`, `33-3`, `LV-10`),
 * for the suggestions; null when the text cannot start one, or is a whole postcode already
 * (`parseSearchPostcode`).
 */
export function searchPostcodePrefix(country: string, raw: string): string | null {
	const format = formatOf(country);
	if (!format?.prefix) return null;
	const text = raw.trim();
	if (!text || text.length > 12) return null;
	const compact = compactOf(country.toUpperCase(), text);
	if (!/^[A-Z0-9]+$/.test(compact)) return null;
	return format.prefix(compact);
}

/**
 * Whether a text can name a place by its name: it has a letter the places' names are matched by.
 * Latin letters (with or without accents) and Greek ones are kept by `directory.text_norm`
 * (Greek written in Latin letters first); Cyrillic ones by `directory.place_name_key` (0040),
 * which writes them in Latin letters first, so "Нарва" and "Рига" are looked up among the
 * places' other names (`directory.place_names`). A text in another script normalises to nothing,
 * and nothing is looked up for it: an empty name would read every place of every market.
 */
export function isPlaceNameText(raw: string): boolean {
	return /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(raw);
}

/**
 * Whether a text can be looked up at all among the places of a market: a place name
 * (`isPlaceNameText`) or digits (a code, a postcode).
 */
export function isPlaceLookupText(raw: string): boolean {
	return isPlaceNameText(raw) || /\d/.test(raw);
}

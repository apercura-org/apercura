/**
 * Names and addresses of the UK lists as printed on the pages.
 *
 * The NHS lists write most names in capitals (`THE DENSHAM SURGERY`, `STOCKTON-ON-TEES`):
 * `titleCaseGb` gives them the case British English writes them in (`The Densham Surgery`,
 * `Stockton-on-Tees`, `St John's`, `McCann`, `NHS`), and spells out the abbreviations of the
 * 40-character legacy fields (`MEDICAL CTR` -> `Medical Centre`).
 *
 * Minimisation: the Open Government Licence "does not cover personal data", and the
 * directory lists practices, never people (docs/adr/0002-multi-country.md). A practice
 * whose published name names a person (`DR A EXAMPLE & PARTNERS`, `MR B SAMPLE`,
 * `Drs Demo, Test & Mock`) is shown under its premises (`Falls Road Surgery`), else its
 * street (`12 Example Street`), else its town; the person's name is never stored.
 */

/** Words printed in capitals whatever the source's case. */
const UPPERCASE = new Set([
	"NHS",
	"GP",
	"GPS",
	"UK",
	"LLP",
	"PLC",
	"PMS",
	"APMS",
	"GMS",
	"ICB",
	"CIC",
	"HC",
	"PCN",
	"PCS",
	"BUPA",
	"YMCA",
	"HMP",
	"HMYOI",
	"II",
	"III",
	"IV",
]);

/** Words printed in lowercase inside a name (`Newcastle upon Tyne`, `Stockton-on-Tees`). */
const LOWERCASE = new Set([
	"and",
	"of",
	"the",
	"on",
	"upon",
	"in",
	"at",
	"by",
	"de",
	"la",
	"le",
	"under",
	"with",
	"for",
	"y",
	"yr",
	"a",
]);

/** Abbreviations of the legacy fields, spelled out. */
const SPELLED_OUT: Readonly<Record<string, string>> = {
	CTR: "Centre",
	CTRE: "Centre",
	CNTR: "Centre",
	PRACT: "Practice",
	PRAC: "Practice",
	SURG: "Surgery",
	HLTH: "Health",
	PRIM: "Primary",
};

/** Two-letter words without a vowel that are abbreviations of words, not initials (`St`, `Rd`). */
const ABBREVIATIONS = new Set([
	"ST",
	"DR",
	"MR",
	"MS",
	"RD",
	"SQ",
	"CL",
	"CT",
	"PL",
	"MT",
	"FT",
	"PK",
	"LN",
]);

function caseWord(word: string, first: boolean): string {
	const upper = word.toUpperCase();
	if (UPPERCASE.has(upper)) return upper;
	// Initials written together (`DG Smile`, `KM Dental`).
	if (/^[B-DF-HJ-NP-TV-XZ]{2}$/.test(upper) && !ABBREVIATIONS.has(upper)) return upper;
	const spelled = SPELLED_OUT[upper];
	if (spelled) return spelled;
	if (/^\d+(ST|ND|RD|TH)$/.test(upper)) return word.toLowerCase();
	if (/\d/.test(word)) return upper;
	const lower = word.toLowerCase();
	if (!first && LOWERCASE.has(lower)) return lower;
	// Mc and O' surnames and place names: McCann, O'Neill.
	if (/^mc[a-z]{2,}$/.test(lower)) return `Mc${lower.charAt(2).toUpperCase()}${lower.slice(3)}`;
	if (/^o'[a-z]{2,}$/.test(lower)) return `O'${lower.charAt(2).toUpperCase()}${lower.slice(3)}`;
	// An apostrophe s stays lowercase: St John's.
	return lower.replace(/^\p{L}/u, (char) => char.toUpperCase());
}

/**
 * A name or address line in British English case: each word capitalized, small
 * words lowercase inside a name, hyphenated parts each cased, acronyms kept.
 * Text already in mixed case (the Scottish lists) is only trimmed and spaced.
 */
export function titleCaseGb(value: string | null | undefined): string {
	const text = (value ?? "").replace(/\s+/g, " ").trim();
	if (!text) return "";
	// Mixed case is the source's own (the Scottish lists): kept, but for a capital after an
	// apostrophe (`Whyteman'S Brae`).
	if (/[a-z]/.test(text) && /[A-Z]/.test(text)) return text.replace(/(\p{Ll})'S\b/gu, "$1's");
	let index = 0;
	let previous = "";
	return text.replace(/[\p{L}\p{N}']+/gu, (word, offset: number) => {
		// A name starts the text, a bracket, a line part, or follows a house number (`5 The Green`).
		// The two characters before the word only (spaces are single): reading the whole text
		// before each word was quadratic on a long one.
		const before = text.slice(Math.max(0, offset - 2), offset);
		const first = index++ === 0 || /[(/,] ?$/.test(before) || /^\d+[A-Z]?$/i.test(previous);
		previous = word;
		return word
			.split("-")
			.map((part, partIndex) => (part ? caseWord(part, first && partIndex === 0) : part))
			.join("-");
	});
}

/** Words of an organisation's name: a name with one of them is not a list of people's names. */
const ORGANISATION_WORDS =
	/\b(SURGERY|SURGERIES|PRACTICE|PRACT|PRAC|MEDICAL|MED|HEALTH|HEALTHCARE|CENTRE|CENTER|CTR|CTRE|CLINIC|CARE|GROUP|PARTNERSHIP|DENTAL|DENTISTRY|DENTISTS?|ORTHODONTICS?|SMILES?|TEETH|TOOTH|PHARMACY|PHARMACIES|CHEMISTS?|DISPENSARY|HOUSE|LODGE|HALL|COURT|NHS|PCS|MEDDYGFA|DEINTYDDFA|FFERYLLFA|LTD|LIMITED|LLP|PLC|UNIT|TRUST|SERVICES?|ROAD|STREET|LANE|AVENUE|PARK|SQUARE|VILLAGE|TOWN|CITY|OPTICIANS?|OPTOMETRISTS?|OPTOMETRY|OPTICAL|OPTICS|EYECARE|EYEWEAR|EYES?|VISION|SIGHT|SPECS|HOSPITAL|HOSPICE|INFIRMARY|NURSING|HOMES?|RESIDENTIAL|MANOR|GRANGE|COTTAGES?)\b/;

/** A title before a person's name (`DR`, `Drs`, `MR`, `MRS`, `MS`, `MISS`, `PROF`). */
const PERSONAL_TITLE = /(^|[\s,(&/])(DR|DRS|MR|MRS|MS|MISS|PROF)\.?(?=\s|$)/;

/**
 * True when a published practice name names a person rather than a practice: it
 * carries a personal title (`DR A EXAMPLE`, `Drs Demo, Test & Mock`, `MRS B SAMPLE`), a
 * partners formula (`EXAMPLE & PARTNERS`), initials and a surname alone (`A B SAMPLE`), or
 * names joined by `&` or `and` without any word of an organisation (`DEMO TEST & MOCK`); a
 * comma alone is an address (`WARRENPOINT, NEWRY`). Errs on the
 * side of the person: a pharmacy called `DR PHARMACY` is shown under its premises.
 */
export function namesAPerson(name: string | null | undefined): boolean {
	const text = (name ?? "").toUpperCase().replace(/\s+/g, " ").trim();
	if (!text) return false;
	if (PERSONAL_TITLE.test(text)) return true;
	if (/(&|\bAND)\s*PARTNERS?\b/.test(text)) return true;
	if (ORGANISATION_WORDS.test(text)) return false;
	return /^(?:[A-Z]\.?\s+){1,3}[A-Z][A-Z'-]+$/.test(text) || /&|\bAND\b/.test(text);
}

/** True when an address line names premises (`FALLS ROAD SURGERY`, `HOLYWOOD ARCHES HEALTH CENTRE`). */
export function isPremisesName(line: string | null | undefined): boolean {
	const text = (line ?? "").toUpperCase().trim();
	if (!text || /^\d/.test(text) || namesAPerson(text)) return false;
	return /\b(SURGERY|SURGERIES|PRACTICE|MEDICAL|HEALTH|HEALTHCARE|CENTRE|CLINIC|DENTAL|DENTISTRY|PHARMACY|CHEMISTS?|DISPENSARY|MEDDYGFA|DEINTYDDFA|FFERYLLFA|HOSPITAL|HOSPICE|INFIRMARY|NURSING HOME|CARE HOME|OPTICIANS?)\b/.test(
		text,
	);
}

/**
 * The name a UK practice is shown under: its published name in British English case,
 * unless it names a person; then the first address line that names premises, else the
 * first address line (the street), else the town. Never empty when the practice has an
 * address.
 *
 * Given the practice's `kind` (`PRACTICE_KIND_NAMES`), a name that is only an address, as
 * published (`27 WEST ROAD`) or taken from the address lines, is given the kind first (`Dental
 * practice, 27 West Road`), and a published name that brackets its kind after the address is
 * turned round (`The Dental Practice, 543-547 Anlaby Road`).
 */
export function practiceDisplayName(
	publishedName: string | null | undefined,
	addressLines: readonly (string | null | undefined)[],
	town: string | null | undefined,
	kind?: string,
): { name: string; minimised: boolean } {
	const published = (publishedName ?? "").replace(/\s+/g, " ").trim();
	const lines = addressLines.map((line) => (line ?? "").trim()).filter(Boolean);
	if (published && !namesAPerson(published)) {
		if (kind) {
			const bracketed = bracketedName(published);
			if (bracketed) return { name: bracketed, minimised: false };
			if (isAddressName(published)) {
				const rest = lines.filter((line) => line.toUpperCase() !== published.toUpperCase());
				return { name: addressName(published, rest, kind), minimised: false };
			}
		}
		return { name: titleCaseGb(published), minimised: false };
	}
	const premises = lines.find((line) => isPremisesName(line));
	const index = premises ? -1 : lines.findIndex((line) => !namesAPerson(line));
	const street = index >= 0 ? lines[index] : undefined;
	const name =
		kind && street && isAddressName(street)
			? addressName(street, lines.slice(index + 1), kind)
			: titleCaseGb(premises ?? street ?? (town ?? "").trim());
	return { name, minimised: published !== "" };
}

/** Words that make a line a practice's name rather than its address (`121 Pharmacy`, `130 Dental`). */
const NAME_WORDS =
	/\b(SURGERY|SURGERIES|PRACTICE|MEDICAL|HEALTH|HEALTHCARE|CLINIC|CARE|DENTAL|DENTISTS?|DENTISTRY|ORTHODONTICS?|SMILES?|TEETH|TOOTH|PHARMACY|PHARMACIST|PHARMACISTS|CHEMISTS?|DISPENSARY|MEDDYGFA|DEINTYDDFA|FFERYLLFA|OPTICIANS?|OPTOMETRISTS?|OPTICAL|EYECARE|HOSPITAL|HOSPICE|INFIRMARY|NURSING|HOME)\b/i;

/**
 * A line that only names a unit or a floor of a building (`UNIT 2`, `2ND FLOOR`, `UNIT 5 6`,
 * `UNITS 3-4`). Each number after the first follows a separator or a space, so that a run of
 * digits is read one way only: no backtracking on a long one (CodeQL js/redos).
 */
const UNIT_ONLY =
	/^(?:(?:UNITS?|SUITE|SHOP|KIOSK|BLOCK|FLAT)\s*\d+[A-Z]?(?:(?:\s*[-&/,]\s*|\s+)\d+[A-Z]?)*|(?:\d+(?:ST|ND|RD|TH)|GROUND|FIRST|SECOND|THIRD|UPPER|LOWER)\s+FLOOR)$/i;

/**
 * True when a name is an address rather than a name: it starts with a house number or a unit
 * (`27 WEST ROAD`, `UNIT 2`, `2ND FLOOR`) and has no word of a practice's name (`121 PHARMACY`
 * and `323 DURHAM ROAD DENTAL PRACTICE` are names).
 */
export function isAddressName(line: string | null | undefined): boolean {
	const text = (line ?? "").replace(/\s+/g, " ").trim();
	if (!text || NAME_WORDS.test(text)) return false;
	return /^\d/.test(text) || UNIT_ONLY.test(text) || /^(UNITS?|SUITE|FLAT|SHOP)\s/i.test(text);
}

/**
 * What a practice is called when its name has to be built from its address (`Dental practice,
 * 27 West Road`), by profession code.
 */
export const PRACTICE_KIND_NAMES: Readonly<Record<string, string>> = {
	GB_GP: "GP practice",
	GB_DENTAL: "Dental practice",
	GB_PHARMACY: "Pharmacy",
	GB_OPTICIAN: "Optician",
	GB_CARE_HOME: "Care home",
	GB_HOSPITAL: "Hospital",
	GB_HOSPICE: "Hospice",
	GB_URGENT_CARE: "Urgent care centre",
};

/**
 * A name built from an address: the kind of practice, then the address (`Dental practice, 27
 * West Road`), so that it reads as a practice and does not sort before every named one. A unit
 * or a floor alone takes the next address line (`Dental practice, Unit 2, Roseberry Shopping
 * Centre`).
 */
function addressName(address: string, nextLines: readonly string[], kind: string): string {
	const parts = [address];
	if (UNIT_ONLY.test(address.replace(/\s+/g, " ").trim())) {
		const next = nextLines.find((line) => !namesAPerson(line));
		if (next) parts.push(next);
	}
	return `${kind}, ${parts.map(titleCaseGb).join(", ")}`;
}

/**
 * A published name that puts the address first and its kind in brackets (`543 - 547 ANLABY ROAD
 * [THE DENTAL PRACTICE]`, `132 KNIGHTS HILL (DENTAL SURGERY)`): the kind first, then the address
 * (`The Dental Practice, 543-547 Anlaby Road`). Null for any other name.
 */
function bracketedName(published: string): string | null {
	const match = /^(.+?)\s*[[(]([^\])[(]+)[\])]$/.exec(published);
	if (!match?.[1] || !match[2]) return null;
	if (!/^\d/.test(match[1]) || !NAME_WORDS.test(match[2])) return null;
	return `${titleCaseGb(match[2])}, ${titleCaseGb(match[1].replace(/\s*-\s*/g, "-"))}`;
}

/**
 * Contractor companies of Public Health Scotland's dispenser list and the name their pharmacies
 * trade under, written as NHS England's list writes the same chains (`BOOTS`, `WELL`,
 * `ROWLANDS PHARMACY`…). Only companies whose trading name is certain are here.
 */
const CHAIN_BRANDS: readonly (readonly [RegExp, string])[] = [
	[/^BOOTS\b/, "Boots"],
	[/^BESTWAY NATIONAL CHEMISTS\b/, "Well"],
	[/^L\.? ROWLANDS? (?:&|AND) CO(?:MPANY)?\b/, "Rowlands Pharmacy"],
	[/^(?:WM\.? )?MORRISONS? SUPERMARKETS?\b/, "Morrisons Pharmacy"],
	[/^ASDA STORES\b/, "Asda Pharmacy"],
	[/^TESCO STORES\b/, "Tesco Pharmacy"],
	[/^SUPERDRUG STORES\b/, "Superdrug Pharmacy"],
];

/** A company's legal form and bracketed qualifiers at the end of its name (`(RETAIL) LTD`, `PLC`). */
const LEGAL_FORMS = [
	"LTD",
	"LIMITED",
	"PLC",
	"LLP",
	"(RETAIL)",
	"(UK)",
	"(SCOTLAND)",
	"(PHARMACISTS)",
	"(PHARMACIES)",
	"(REGISTERED)",
	"(CHEMISTS)",
];

const isSeparator = (char: string | undefined) => char === "," || (!!char && /\s/.test(char));

/**
 * A company's name without the legal forms at its end, each after a space or a comma (`EXAMPLE
 * (RETAIL) LTD.` -> `EXAMPLE`). Plain string logic, from the end: linear on any input, where a
 * regular expression repeating `[\s,]+` before each form backtracked (CodeQL js/redos).
 */
export function stripLegalForm(text: string): string {
	let end = text.length;
	for (;;) {
		const stop = text[end - 1] === "." ? end - 1 : end;
		const tail = text.slice(Math.max(0, stop - 16), stop).toUpperCase();
		const form = LEGAL_FORMS.find((candidate) => tail.endsWith(candidate));
		if (!form) break;
		let start = stop - form.length;
		if (!isSeparator(text[start - 1])) break;
		while (start > 0 && isSeparator(text[start - 1])) start--;
		end = start;
	}
	return text.slice(0, end);
}

/**
 * Words of a pharmacy's trading name (`KEMNAY PHARMACY`, `M & D GREEN DISPENSING CHEMIST`, `THE
 * RED BAND CHEMICAL COMPANY`): a contractor's name without one is a holding company's (`LP NORTH
 * ELEVEN LTD`), one named after people (`J & P INNES LTD`) or a sole trader's own name, which
 * tells a patient nothing, or names a person.
 */
const PHARMACY_WORDS =
	/\b(PHARMACY|PHARMACIES|PHARMACIST|PHARMACISTS|CHEMISTS?|CHEMICAL|DISPENSARY|DISPENSING|APOTHECARY|DRUGS?|DRUGSTORE|MEDICINES?|FFERYLLFA)\b/i;

/** What a pharmacy is called when its contractor's name is no trading name (`Pharmacy, Annan`). */
const GENERIC_PHARMACY = "Pharmacy";

/**
 * The name a Scottish pharmacy trades under, from its contractor's name: the chain's brand
 * (`BOOTS UK LTD` -> `Boots`), else the company's name without its legal form when it is a
 * pharmacy's (`KEMNAY PHARMACY LTD` -> `Kemnay Pharmacy`), else `Pharmacy` (`PHARMACY_WORDS`):
 * a holding company's name, or a person's, is never shown. What follows the legal form after a
 * dash is never kept: it can name a person (`EXAMPLE LTD- A PERSON`).
 */
export function contractorBrand(contractor: string): string {
	const text = contractor
		.replace(/\s+/g, " ")
		.trim()
		.replace(/\b(LTD|LIMITED|PLC|LLP)\.?\s*[-–].*$/i, "$1");
	const upper = text.toUpperCase();
	for (const [pattern, brand] of CHAIN_BRANDS) if (pattern.test(upper)) return brand;
	// A trailing bracket names a holding company or a branch (`NEILSTON PHARMACY LTD (EXAMPLE
	// HOLDING LTD)`): left out, then the legal form.
	const bare = stripLegalForm(
		stripLegalForm(text).replace(/\s*[([{][^()[\]{}]*[)\]}]$/, ""),
	).trim();
	if (!bare || !PHARMACY_WORDS.test(bare) || namesAPerson(bare)) return GENERIC_PHARMACY;
	return titleCaseGb(bare);
}

/** Words of a street or a building (`MAIN STREET`, `THE REGENT CENTRE`): not a locality. */
const STREET_WORDS =
	/\b(STREET|ST|ROAD|RD|AVENUE|AVE|DRIVE|DR|LANE|PLACE|TERRACE|CRESCENT|WAY|SQUARE|GARDENS|COURT|WYND|BRAE|GATE|ROW|PARADE|WALK|CLOSE|VIEW|HILL|QUAY|PARK|CENTRE|CENTER|PRECINCT|MALL|ARCADE|DEPARTMENT|BUILDING|HOUSE|UNIT|UNITS|FLOOR|SHOP|C\/O)\b/i;

/** The parts of an address's lines, split at their commas (`UNIT 9, THE REGENT CENTRE`). */
const addressParts = (lines: readonly string[]) =>
	lines.flatMap((line) => line.split(",")).map((part) => part.replace(/\s+/g, " ").trim());

/** The street of an address without its number (`277 BYRES ROAD` -> `BYRES ROAD`), past a unit. */
function streetOf(lines: readonly string[]): string | null {
	for (const part of addressParts(lines)) {
		if (!part || UNIT_ONLY.test(part) || /\b(DEPARTMENT|C\/O)\b/i.test(part)) continue;
		const street = part
			.replace(/^(?:UNITS?|SHOP|SUITE)\s+[\dA-Z]{1,4}\b[\s,]*/i, "")
			.replace(/^\d+[A-Z]?(?:\s*[-/&]\s*\d+[A-Z]?)*\s+/i, "")
			.trim();
		if (street && !/^\d/.test(street)) return street;
	}
	return null;
}

/** The most precise locality line of an address: a place's name, not a street (`MILNGAVIE`). */
function localityOf(localities: readonly string[]): string | null {
	const places = addressParts(localities).filter(
		(part) => part && !/\d/.test(part) && !STREET_WORDS.test(part),
	);
	return places.at(-1) ?? null;
}

export type ContractorPharmacy = {
	/** The contractor's name as the list publishes it. */
	contractor: string;
	/** The address lines before the town. */
	lines: readonly string[];
	/** The locality lines (the address lines after the first). */
	localities: readonly string[];
	/** The town (the last line). */
	town: string | null;
};

/**
 * The names of pharmacies listed under their contractor's name (Scotland's dispenser list): the
 * trading name (`contractorBrand`) alone when the list has one pharmacy under it, else the
 * trading name and the first place that tells the pharmacy from the others of the same name, as
 * a chain's branches are named: its town (`Boots, Bearsden`), else its locality (`Boots,
 * Milngavie`), else its street (`Boots, Byres Road`), else its first address line (`Boots, 277
 * Byres Road`). A pharmacy whose contractor's name is no trading name is always named by its
 * place (`Pharmacy, Annan`), never `Pharmacy` alone. A name in `reserved` (the list's other
 * pharmacies') is never given.
 */
export function contractorPharmacyNames(
	pharmacies: readonly ContractorPharmacy[],
	reserved: Iterable<string> = [],
): string[] {
	const brands = pharmacies.map((pharmacy) => contractorBrand(pharmacy.contractor));
	const names: string[] = brands.map(() => "");
	const tally = (keys: readonly (string | null)[]) => {
		const counts = new Map<string, number>();
		for (const key of keys) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
		return counts;
	};
	const brandCounts = tally(brands);
	let pending = brands.flatMap((brand, index) => {
		if (brandCounts.get(brand) !== 1 || brand === GENERIC_PHARMACY) return [index];
		names[index] = brand;
		return [];
	});
	const taken = new Set([...reserved, ...names.filter(Boolean)]);
	const levels: ((pharmacy: ContractorPharmacy) => string | null)[] = [
		(pharmacy) => pharmacy.town,
		(pharmacy) => localityOf(pharmacy.localities),
		(pharmacy) => streetOf(pharmacy.lines),
		(pharmacy) => pharmacy.lines[0] ?? null,
		// The same address line in two towns (`8 High Street`): the town after it.
		(pharmacy) =>
			pharmacy.lines[0] && pharmacy.town ? `${pharmacy.lines[0]}, ${pharmacy.town}` : null,
	];
	for (const level of levels) {
		const keys = pending.map((index) => {
			const place = level(pharmacies[index] as ContractorPharmacy);
			return place ? `${brands[index]}, ${titleCaseGb(place)}` : null;
		});
		const counts = tally(keys);
		pending = pending.filter((index, position) => {
			const key = keys[position];
			if (!key || counts.get(key) !== 1 || taken.has(key)) return true;
			names[index] = key;
			taken.add(key);
			return false;
		});
	}
	// Two pharmacies of the same name at the same address: the name and the address, as listed.
	for (const index of pending) {
		const pharmacy = pharmacies[index] as ContractorPharmacy;
		const place = pharmacy.lines[0] ?? pharmacy.town;
		names[index] = place ? `${brands[index]}, ${titleCaseGb(place)}` : (brands[index] ?? "");
	}
	return names;
}

/**
 * The trailing bracket of a name (`(CARE HOME)`, `(MIDSOMER NORTON)`): what it holds and where it
 * starts, or null. Plain string logic, linear on any input.
 */
export function trailingBracket(text: string): { inner: string; index: number } | null {
	const trimmed = text.trimEnd();
	if (!trimmed.endsWith(")")) return null;
	const open = trimmed.lastIndexOf("(");
	if (open < 0) return null;
	const inner = trimmed.slice(open + 1, -1);
	return inner.includes(")") ? null : { inner, index: open };
}

/** What a care service's name brackets about its own kind (`(Care Home)`, `(Nursing Home)`). */
const KIND_QUALIFIER = /^(?:CARE|NURSING|RESIDENTIAL)(?: HOME)?$/i;

/** A company's legal form as a word (`LTD`, `Limited`): what follows it is the trading name. */
const LEGAL_FORM_WORD = /^(?:LTD|LIMITED|PLC|LLP)\.?$/i;

/**
 * A company's name and its trading name run together (`PRIDE IN CARE LTD GLANDOVERY HOUSE`,
 * `N&R GORDON LTD GORDONS CHEMISTS`): the words after the last legal form, else the name. Plain
 * word logic, linear on any input.
 */
function afterLegalForm(text: string): string {
	const words = text.split(" ").filter(Boolean);
	let last = -1;
	for (let index = 0; index < words.length - 1; index++) {
		if (LEGAL_FORM_WORD.test(words[index] ?? "")) last = index;
	}
	return last < 0 ? text : words.slice(last + 1).join(" ");
}

/**
 * Words of an optician's trading name beyond `ORGANISATION_WORDS` (`ISIGHT DIRECT`, `THE
 * SPECTACLE SHOP`, `AYLESBURY EXTRA`, a Tesco Extra's): a name with one is no person's.
 */
const TRADE_WORDS =
	/\b(SPECSAVERS|SPECSCAVERS|TESCO|ASDA|BOOTS|EXTRA|SPECTACLES?|GLASSES|OPTIC|OPTIK|OPTIKAL|OPITICAL|OPTOMERTY|LENS|LENSES|CONTACT|SHOP|STORE|FACTORY|DIRECT|LAB|ASSOCIATES|CONSULTANCY|SOLUTIONS|INCORPORATED|EXPORT|ISIGHT|EYEHUT|SEEABILITY|VISIONCARE|HEALTHCALL|OPHTHALMIC|FOCUS|RD|SUPERSTORE|SUPERMARKET|STATION|SQ|OPTICALS|OPTIQUE|OPTX|EYEWORKS|EYECENTRE|EYECLINIC|HOMECARE|SONS|TRADING|WHOLSALE|WHOLESALE|COSTCO|MOSCOT|OCCHIALI|EYEFUL|IMPACT|PLUS)\b/;

/**
 * True when a name, read as an optician's, names a person: the rule of `namesAPerson`, and also a
 * surname and initials or a forename (`Wilson, Kenneth`, `Gervais, G`), or two to four words
 * without any word of an organisation or a trade (`ROBERT LINSKY`, `PATRICIA WILD (DOUGLAS)`): it
 * errs on the side of the person, and a place's name read so (`SHEFFIELD ABBEYDALE`) is only
 * shown as the optician's address. A one-word name is a brand (`SPECSAVERS`, `Barbour`).
 */
export function namesAPersonStrictly(name: string | null | undefined): boolean {
	const text = (name ?? "")
		.replace(/\([^()]*\)/g, " ")
		.toUpperCase()
		.replace(/\s+/g, " ")
		.trim();
	if (!text) return false;
	if (namesAPerson(text)) return true;
	if (ORGANISATION_WORDS.test(text) || TRADE_WORDS.test(text)) return false;
	if (/^[A-Z'-]+, ?[A-Z]/.test(text)) return true;
	const words = text.split(" ");
	return (
		words.length >= 2 && words.length <= 4 && words.every((word) => /^[A-Z][A-Z'.-]*$/.test(word))
	);
}

/**
 * The name a care service, a hospital or an optician is shown under, from the name its register
 * publishes (#309: a company or a person is never the name when a better one exists):
 * - the trading name after `T/A` (`H & AM MCGRATH T/A VILLAGE PHARMACY` -> `Village Pharmacy`);
 * - each part between dashes (`Mydentist - Church Street - Eccles` -> `Mydentist, Church Street,
 *   Eccles`) without its legal form (`Ebury Court Residential Home Limited`), and the company's
 *   name before a trading name (`PRIDE IN CARE LTD GLANDOVERY HOUSE` -> `Glandovery House`);
 * - a part that names a person is left out (`Mrs A and Mr R Brooks - 5 Everton Road` -> `Care
 *   home, 5 Everton Road`), and so is a trailing bracket naming the kind or a company (`TREMORA
 *   COTTAGE (CARE HOME)`, `BRYN ILLYTDD ( CARE BY MORRIS LTD )`);
 * - then `practiceDisplayName`: an address alone takes the kind first, and a name with nothing
 *   left takes the premises, the street or the town.
 *
 * `strict` reads names as an optician's (`namesAPersonStrictly`).
 */
export function serviceDisplayName(
	publishedName: string | null | undefined,
	addressLines: readonly (string | null | undefined)[],
	town: string | null | undefined,
	kind: string,
	{ strict = false }: { strict?: boolean } = {},
): { name: string; minimised: boolean } {
	const isPerson = strict ? namesAPersonStrictly : namesAPerson;
	let text = (publishedName ?? "")
		.replace(/\s+/g, " ")
		.trim()
		// `Dr.Mali Dental Clinic`: a title is a word of its own.
		.replace(/\b(DR|DRS|MRS?|MISS|MS|PROF)\.(?=\p{L})/giu, "$1. ")
		// `Allenbrook Home (Halesowen)Ltd`, `Leightons Limited-Putney`: the legal form apart.
		.replace(/\)(?=(?:LTD|LIMITED)\b)/gi, ") ")
		// `Leightons Limited-Putney`, `Moore Care (Registered) Limited, Woodsmoore`: the legal form
		// apart, and what follows it a part of its own (a comma alone can be a surname's: `Wilson, K`).
		.replace(/\b(LTD|LIMITED|PLC|LLP)\.? ?[-,] ?/gi, "$1 - ");
	const tradingAs = /\bT\/A\b|\bTRADING AS\b/i.exec(text);
	if (tradingAs) {
		const traded = text.slice(tradingAs.index + tradingAs[0].length).trim();
		if (traded && !isPerson(traded)) text = traded;
		else text = text.slice(0, tradingAs.index).trim();
	}
	let dropped = false;
	const bracket = trailingBracket(text);
	if (bracket) {
		const inner = bracket.inner;
		const company = inner.split(" ").some((word) => LEGAL_FORM_WORD.test(word));
		if (KIND_QUALIFIER.test(inner.trim()) || company || !inner.trim()) {
			text = text.slice(0, bracket.index).trim();
		} else if (isPerson(inner)) {
			text = text.slice(0, bracket.index).trim();
			dropped = true;
		}
	}
	const parts: string[] = [];
	let firstDropped = false;
	// The text is single-spaced: a dash between spaces separates the parts. The first names the
	// business; the others mostly its place (`SPECSAVERS - POTTERS BAR`), read by the plain rule.
	const raws = text.replace(/ – /g, " - ").split(" - ");
	raws.forEach((raw, index) => {
		const part = afterLegalForm(stripLegalForm(raw.trim()).trim()).trim();
		if (!part || LEGAL_FORM_WORD.test(part)) return;
		if (index === 0 ? isPerson(part) : namesAPerson(part)) {
			dropped = true;
			if (index === 0) firstDropped = true;
			return;
		}
		parts.push(part);
	});
	// The business's own name was a person's: what is left is its place (`CECIL AMEY LTD - HOLT`
	// -> `Optician, Holt`), unless it names a practice (`Dr S Etemadi - DSE Dental Practice`).
	if (firstDropped && parts.length > 0 && !parts.some((part) => NAME_WORDS.test(part))) {
		const place = parts.map(titleCaseGb).join(", ");
		return { name: place.startsWith(`${kind}, `) ? place : `${kind}, ${place}`, minimised: true };
	}
	if (parts.length === 0) {
		// The premises, street or town, the kind first unless the line names one (`Rozelle Nursing
		// Home`): a shopping centre is no optician's name (`Optician, Weston Favell Centre`).
		const fallback = practiceDisplayName(null, addressLines, town, kind).name;
		const name =
			!fallback || NAME_WORDS.test(fallback) || fallback.startsWith(`${kind}, `)
				? fallback
				: `${kind}, ${fallback}`;
		return { name, minimised: dropped || text !== "" };
	}
	const { name, minimised } = practiceDisplayName(parts.join(", "), addressLines, town, kind);
	return { name, minimised: minimised || dropped };
}

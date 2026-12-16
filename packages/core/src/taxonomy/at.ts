/**
 * Austrian health taxonomy: the specialty labels ("Fach") of the regional
 * doctors lists (Vienna, Styria) mapped to German listing slugs.
 *
 * Derived by hand from the `FACH` values of the two open datasets and from the
 * Ärztinnen-/Ärzte-Ausbildungsordnung 2015 (ÄAO 2015), which names the
 * specialties ("Sonderfächer") the lists use. Earlier names of the same field
 * (ÄAO 1994/2006: "Lungenkrankheiten", "Unfallchirurgie", "Psychiatrie und
 * Neurologie") share the slug of their current specialty where patients would
 * look for one listing.
 *
 * A source label is turned into a specialty code by `atSpecialtyCodeOf`, which
 * drops the Styrian `AM - ` (Ärztin/Arzt für Allgemeinmedizin) and `FA - `
 * (Fachärztin/Facharzt) prefixes, spells `u.` out as `und` and compares the
 * label without case, accents or punctuation. Codes are the slug of the
 * canonical label, so they read in the data (`innere-medizin-und-kardiologie`).
 *
 * Labels are not stored here: they live in the i18n catalogs under
 * `taxonomy.*`, keyed by listing slug, like the French ones. Any label missing
 * from these tables is reported by the import (`unknownSpecialties`).
 *
 * Listing slugs are German and never collide with a French one (tested), so a
 * listing slug always names one market.
 */
import { slugifyDe } from "../slugify";

/** Doctors (Ärztinnen und Ärzte): the Vienna, Styria and Salzburg lists. */
export const AT_DOCTOR = "ARZT";

/** Dentists (Zahnärztinnen und Zahnärzte): the Salzburg dentists list. */
export const AT_DENTIST = "ZAHNARZT";

/** Profession codes of the Austrian sources and their URL slugs. */
export const AT_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	// The listing of doctors without a specialty in the lists ("Approbierte Ärztin/Approbierter
	// Arzt", "unbekannt"). Never `arzt`: that is the first segment of a practitioner page.
	[AT_DOCTOR]: { slug: "aerzte", enabled: true },
	[AT_DENTIST]: { slug: "zahnaerzte", enabled: true },
};

export const AT_DEFAULT_PROFESSIONS = [AT_DOCTOR, AT_DENTIST] as const;

/**
 * Canonical specialty codes and their listing slugs. Several codes share one
 * slug when they are the same field for a patient (old and new names, the
 * general and the family-medicine titles of general practice).
 */
export const AT_SPECIALTIES: Readonly<Record<string, { slug: string }>> = {
	allgemeinmedizin: { slug: "allgemeinmedizin" },
	"allgemein-und-familienmedizin": { slug: "allgemeinmedizin" },
	"innere-medizin": { slug: "innere-medizin" },
	"innere-medizin-und-intensivmedizin": { slug: "innere-medizin" },
	"innere-medizin-und-kardiologie": { slug: "kardiologie" },
	"innere-medizin-und-pneumologie": { slug: "pneumologie" },
	lungenkrankheiten: { slug: "pneumologie" },
	"innere-medizin-und-gastroenterologie-und-hepatologie": { slug: "gastroenterologie" },
	"innere-medizin-und-endokrinologie-und-diabetologie": { slug: "endokrinologie" },
	"innere-medizin-und-haematologie-und-internistische-onkologie": {
		slug: "haematologie-und-onkologie",
	},
	"innere-medizin-und-angiologie": { slug: "angiologie" },
	"innere-medizin-und-infektiologie": { slug: "infektiologie" },
	"innere-medizin-und-rheumatologie": { slug: "rheumatologie" },
	"innere-medizin-und-nephrologie": { slug: "nephrologie" },
	"frauenheilkunde-und-geburtshilfe": { slug: "frauenheilkunde" },
	"allgemeinchirurgie-und-viszeralchirurgie": { slug: "chirurgie" },
	chirurgie: { slug: "chirurgie" },
	"allgemeinchirurgie-und-gefaesschirurgie": { slug: "gefaesschirurgie" },
	"orthopaedie-und-orthopaedische-chirurgie": { slug: "orthopaedie" },
	"orthopaedie-und-traumatologie": { slug: "orthopaedie" },
	unfallchirurgie: { slug: "unfallchirurgie" },
	"kinder-und-jugendheilkunde": { slug: "kinderheilkunde" },
	"kinder-und-jugendchirurgie": { slug: "kinderchirurgie" },
	"kinder-und-jugendpsychiatrie": { slug: "kinder-und-jugendpsychiatrie" },
	"kinder-und-jugendpsychiatrie-und-psychotherapeutische-medizin": {
		slug: "kinder-und-jugendpsychiatrie",
	},
	"haut-und-geschlechtskrankheiten": { slug: "dermatologie" },
	"augenheilkunde-und-optometrie": { slug: "augenheilkunde" },
	"psychiatrie-und-psychotherapeutische-medizin": { slug: "psychiatrie" },
	psychiatrie: { slug: "psychiatrie" },
	// The former combined specialty ("Nervenheilkunde"), listed under the field named first.
	"psychiatrie-und-neurologie": { slug: "psychiatrie" },
	"neurologie-und-psychiatrie": { slug: "neurologie" },
	neurologie: { slug: "neurologie" },
	"hals-nasen-und-ohrenheilkunde": { slug: "hals-nasen-ohrenheilkunde" },
	"hals-nasen-und-ohrenkrankheiten": { slug: "hals-nasen-ohrenheilkunde" },
	urologie: { slug: "urologie" },
	"plastische-rekonstruktive-und-aesthetische-chirurgie": { slug: "plastische-chirurgie" },
	"anaesthesiologie-und-intensivmedizin": { slug: "anaesthesiologie" },
	radiologie: { slug: "radiologie" },
	"physikalische-medizin-und-allgemeine-rehabilitation": { slug: "physikalische-medizin" },
	neurochirurgie: { slug: "neurochirurgie" },
	"medizinische-und-chemische-labordiagnostik": { slug: "labordiagnostik" },
	"mund-kiefer-und-gesichtschirurgie": { slug: "mund-kiefer-gesichtschirurgie" },
	nuklearmedizin: { slug: "nuklearmedizin" },
	"klinische-pathologie-und-molekularpathologie": { slug: "pathologie" },
	neuropathologie: { slug: "pathologie" },
	herzchirurgie: { slug: "herzchirurgie" },
	thoraxchirurgie: { slug: "thoraxchirurgie" },
	"strahlentherapie-radioonkologie": { slug: "strahlentherapie" },
	"klinische-mikrobiologie-und-hygiene": { slug: "mikrobiologie" },
	virologie: { slug: "mikrobiologie" },
	"medizinische-genetik": { slug: "medizinische-genetik" },
	arbeitsmedizin: { slug: "arbeitsmedizin" },
	"klinische-immunologie": { slug: "immunologie" },
	gerichtsmedizin: { slug: "gerichtsmedizin" },
	transfusionsmedizin: { slug: "transfusionsmedizin" },
	"spezifische-prophylaxe-und-tropenmedizin": { slug: "tropenmedizin" },
	physiologie: { slug: "physiologie" },
	"medizinische-leistungsphysiologie": { slug: "physiologie" },
	"pharmakologie-und-toxikologie": { slug: "pharmakologie" },
	anatomie: { slug: "anatomie" },
};

/**
 * Source labels that name no specialty: the doctor is listed under the
 * profession (`aerzte`). An "approbierte Ärztin" holds the licence to practise
 * from before the 2015 training reform, without a specialty title.
 */
const NO_SPECIALTY = new Set(["approbierte-r-aerzt-in", "approbierter-arzt", "unbekannt"]);

/** Spellings of the sources that are not the canonical label. */
const SPELLINGS: Readonly<Record<string, string>> = {
	"allgemein-medizin": "allgemeinmedizin",
	"allgemeinmedizin-und-familienmedizin": "allgemein-und-familienmedizin",
	"psychatrie-und-neurologie": "psychiatrie-und-neurologie",
	"plastische-aesthetische-und-rekonstruktive-chirurgie":
		"plastische-rekonstruktive-und-aesthetische-chirurgie",
	"allgemeine-chirurgie-und-viszeralchirurgie": "allgemeinchirurgie-und-viszeralchirurgie",
	"orthopaedie-und-traumalogie": "orthopaedie-und-traumatologie",
	"plastische-rekontruktive-und-aesthetische-chirurgie":
		"plastische-rekonstruktive-und-aesthetische-chirurgie",
};

/** Result of reading one source label. */
export type AtSpecialtyLabel =
	/** A known specialty. */
	| { kind: "specialty"; code: string }
	/** A doctor without a specialty title (listed under the profession). */
	| { kind: "none" }
	/** A label the tables do not know (reported by the import, listed under the profession). */
	| { kind: "unknown"; key: string };

/**
 * Reads a `FACH` value of the Vienna or Styria list. The `(ÄAO 1989)` and
 * similar training-regulation notes are dropped: they date the title, they do
 * not change the field.
 */
export function atSpecialtyCodeOf(raw: string | null | undefined): AtSpecialtyLabel {
	const text = (raw ?? "")
		.replace(/^\s*(?:AM|FA)\s*-\s*/i, "")
		.replace(/\((?:ÄAO|AAO)[^()]{0,40}\)/gi, "")
		.replace(/\bu\.\s*/g, "und ")
		.trim();
	const key = slugifyDe(text);
	if (key === "" || NO_SPECIALTY.has(key)) return { kind: "none" };
	const code = SPELLINGS[key] ?? key;
	return AT_SPECIALTIES[code] ? { kind: "specialty", code } : { kind: "unknown", key };
}

/** Specialty codes of general practice (see `primaryAtSpecialty` for doctors with another one). */
const GENERAL_PRACTICE = new Set(["allgemeinmedizin", "allgemein-und-familienmedizin"]);

/** True for the general-practice titles (Allgemeinmedizin, Allgemein- und Familienmedizin). */
export function isGeneralPractice(code: string | null | undefined): boolean {
	return !!code && GENERAL_PRACTICE.has(code);
}

/**
 * Listing slug of an Austrian doctor: the slug of the specialty, else the
 * profession's (`aerzte`).
 */
export function atListingSlugFor(
	professionCode: string,
	specialtyCode: string | null | undefined,
): string | null {
	const profession = AT_PROFESSIONS[professionCode];
	if (!profession) return null;
	if (specialtyCode && professionCode === AT_DOCTOR) {
		const specialty = AT_SPECIALTIES[specialtyCode];
		if (specialty) return specialty.slug;
	}
	return profession.slug;
}

/** Every Austrian listing slug. */
export function allAtListingSlugs(): Set<string> {
	const slugs = new Set<string>();
	for (const profession of Object.values(AT_PROFESSIONS)) slugs.add(profession.slug);
	for (const specialty of Object.values(AT_SPECIALTIES)) slugs.add(specialty.slug);
	return slugs;
}

const AT_LISTING_SLUGS: ReadonlySet<string> = allAtListingSlugs();

/**
 * First URL segments of the Austrian pages that can never be a listing slug:
 * the German route segments of the app (`/at/arzt/…`, `/at/verzeichnis`) and
 * the technical ones.
 */
export const AT_RESERVED_SEGMENTS = [
	"arzt",
	"einrichtung",
	"verzeichnis",
	"suche",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"ueber-uns",
	"open-source",
	"daten",
	"barrierefreiheit",
	"datenschutz",
	"impressum",
	"nutzungsbedingungen",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"apotheken-notdienst",
	"praxisvertretung",
	"auf-ihrer-website",
	"offene-daten",
] as const;

/** True when `slug` can be served as an Austrian listing page. */
export function isAtListingSlug(slug: string): boolean {
	return !(AT_RESERVED_SEGMENTS as readonly string[]).includes(slug) && AT_LISTING_SLUGS.has(slug);
}

/**
 * The family-medicine title (Fachärztin/Facharzt für Allgemein- und
 * Familienmedizin). Since 2025 a general practitioner acquires it on
 * application (§ 262 ÄrzteG 1998) only with 24 months of work in primary care,
 * six of them within the two years before applying: the title says the doctor
 * practises general medicine.
 */
const FAMILY_MEDICINE = "allgemein-und-familienmedizin";

/** One row of a doctor (a practice and a specialty) as `primaryAtSpecialty` reads it. */
export type AtSpecialtyRow = {
	/** The row's specialty code, null when it names none or an unknown one. */
	code: string | null;
	/**
	 * The list's own order of the doctor's practices, 1 first: Vienna numbers
	 * them (`ordination/{n}`), its first being the one a social-insurance
	 * contract is held at when there is one. Null when the list orders a
	 * doctor's rows alphabetically by specialty (Styria, Salzburg), which says
	 * nothing about the practice.
	 */
	rank: number | null;
	/**
	 * The practice the row is at (the list's key of the location), when the
	 * caller knows it: an unranked doctor with a practice of general medicine
	 * only and none of the other specialty only practises general medicine.
	 */
	practice?: string;
};

/**
 * Picks the primary specialty (the listing) of a doctor among the specialties
 * of their rows. A doctor holding general practice and another specialty is
 * listed as a general practitioner when the list says they practise as one,
 * the other specialty being kept as a secondary one (qualifications):
 *
 * 1. when the list ranks the doctor's practices (Vienna), by the first one:
 *    general practice when every row of the lowest rank is general practice,
 *    else the specialist;
 * 2. when it does not (Styria, Salzburg), by the family-medicine title, which
 *    is only granted to doctors working in primary care, or by a practice
 *    where the list gives general practice only while no practice gives the
 *    other specialty only (a GP of a primary care unit who also holds a
 *    psychiatry title at another practice);
 * 3. otherwise as the specialist (a specialist who also holds the general
 *    practice title is looked for as the specialist).
 *
 * Within the chosen group, the specialty with the most rows (practices) wins,
 * then the code. Null when no row names a known specialty.
 */
export function primaryAtSpecialty(rows: readonly AtSpecialtyRow[]): string | null {
	const known = rows.filter(
		(row): row is AtSpecialtyRow & { code: string } => row.code !== null && row.code !== "",
	);
	const general = known.filter((row) => isGeneralPractice(row.code));
	const specialist = known.filter((row) => !isGeneralPractice(row.code));
	if (general.length === 0 || specialist.length === 0) return mostRows(known);
	const ranks = known.flatMap((row) => (row.rank === null ? [] : [row.rank]));
	const firstRank = ranks.length > 0 ? Math.min(...ranks) : null;
	const practisesGeneralMedicine =
		firstRank !== null
			? known.every((row) => row.rank !== firstRank || isGeneralPractice(row.code))
			: general.some((row) => row.code === FAMILY_MEDICINE) || hasGeneralOnlyPractice(known);
	return mostRows(practisesGeneralMedicine ? general : specialist);
}

/**
 * True when one of the doctor's practices lists general practice only and none
 * lists the other specialty only. Rows without a practice say nothing.
 */
function hasGeneralOnlyPractice(rows: readonly (AtSpecialtyRow & { code: string })[]): boolean {
	const kinds = new Map<string, Set<boolean>>();
	for (const row of rows) {
		if (row.practice === undefined) continue;
		const set = kinds.get(row.practice) ?? new Set<boolean>();
		set.add(isGeneralPractice(row.code));
		kinds.set(row.practice, set);
	}
	const only = (general: boolean) =>
		[...kinds.values()].some((set) => set.size === 1 && set.has(general));
	return only(true) && !only(false);
}

/** The code with the most rows, then the first code. */
function mostRows(rows: readonly { code: string }[]): string | null {
	const counts = new Map<string, number>();
	for (const { code } of rows) counts.set(code, (counts.get(code) ?? 0) + 1);
	const ranked = [...counts.entries()].sort(
		([a, countA], [b, countB]) => countB - countA || (a < b ? -1 : a > b ? 1 : 0),
	);
	return ranked[0]?.[0] ?? null;
}

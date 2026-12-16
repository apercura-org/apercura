/**
 * German taxonomy: the kinds of facility the German market lists, mapped to German listing slugs
 * (docs/adr/0002-multi-country.md, "Germany").
 *
 * A German page is a facility: a hospital site or a prevention or rehabilitation clinic of the
 * statistical offices' directory (Destatis, "Verzeichnis der Krankenhäuser und Vorsorge- oder
 * Rehabilitationseinrichtungen"), or a pharmacy of a Land that publishes its pharmacies as open
 * data, or a care home or hospice of a Land that publishes its list of them as open data (#327),
 * or a practice OpenStreetMap maps (#376): a doctor's, a dentist's, a psychotherapist's or a
 * physiotherapist's, filed under the field its tags or its name give (`deOsmPracticeKind` in
 * @apercura/etl), never under a person. Its kind is its profession code (`DE_HOSPITAL`,
 * `DE_PHARMACY`…). A hospital whose every department (Fachabteilung, the § 301 SGB V codes of the directory: `2900` Allgemeine
 * Psychiatrie) is psychiatric or psychosomatic lists with the psychiatric hospitals, one whose
 * every department is a children's one with the children's hospitals, any other with the
 * hospitals; a site the directory gives no department (a day clinic, an outpatient clinic) is
 * told by its name. Every department is shown on the page.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by
 * listing slug, like the other markets'. Listing slugs are German, umlauts spelled out, and never
 * collide with another market's (tested), Austria's German ones included.
 */

/** Hospitals (the directory's general and specialised hospitals, university hospitals included). */
export const DE_HOSPITAL = "DE_HOSPITAL";
/** Hospitals for psychiatry, psychosomatics and psychotherapy, their day and outpatient clinics. */
export const DE_PSYCHIATRIC_HOSPITAL = "DE_PSYCHIATRIC_HOSPITAL";
/** Children's hospitals (paediatrics, neonatology, paediatric cardiology and surgery). */
export const DE_CHILDRENS_HOSPITAL = "DE_CHILDRENS_HOSPITAL";
/** Prevention and rehabilitation clinics (Vorsorge- oder Rehabilitationseinrichtungen). */
export const DE_REHAB_CLINIC = "DE_REHAB_CLINIC";
/** Public pharmacies (öffentliche Apotheken), main pharmacies and branches. */
export const DE_PHARMACY = "DE_PHARMACY";
/**
 * Care homes (Pflegeheime, Alten- und Pflegeheime): full-time residential care under SGB XI,
 * short-term care (Kurzzeitpflege) included; day care (Tagespflege) and ambulant services are not
 * care homes and are not listed.
 */
export const DE_CARE_HOME = "DE_CARE_HOME";
/** Hospices: stationary hospices (stationäre Hospize) and ambulant hospice services. */
export const DE_HOSPICE = "DE_HOSPICE";

/**
 * The practices OpenStreetMap maps (#376), by field: a general practice (Allgemeinmedizin,
 * hausärztliche Innere Medizin), a dentist's (orthodontics and oral surgery included), a
 * paediatrician's, a gynaecologist's, an ophthalmologist's, an ENT's, a dermatologist's, an
 * orthopaedist's, an internist's (cardiology, gastroenterology and the other fields of internal
 * medicine), a urologist's, a psychotherapist's (psychological and medical psychotherapy), a
 * physiotherapist's; any other doctor's practice, or one whose field is not mapped, is a doctor's
 * practice.
 */
export const DE_GP_PRACTICE = "DE_GP_PRACTICE";
export const DE_DENTAL_PRACTICE = "DE_DENTAL_PRACTICE";
export const DE_PAEDIATRIC_PRACTICE = "DE_PAEDIATRIC_PRACTICE";
export const DE_GYNAECOLOGY_PRACTICE = "DE_GYNAECOLOGY_PRACTICE";
export const DE_EYE_PRACTICE = "DE_EYE_PRACTICE";
export const DE_ENT_PRACTICE = "DE_ENT_PRACTICE";
export const DE_DERMATOLOGY_PRACTICE = "DE_DERMATOLOGY_PRACTICE";
export const DE_ORTHOPAEDIC_PRACTICE = "DE_ORTHOPAEDIC_PRACTICE";
export const DE_INTERNAL_MEDICINE_PRACTICE = "DE_INTERNAL_MEDICINE_PRACTICE";
export const DE_UROLOGY_PRACTICE = "DE_UROLOGY_PRACTICE";
export const DE_PSYCHOTHERAPY_PRACTICE = "DE_PSYCHOTHERAPY_PRACTICE";
export const DE_PHYSIOTHERAPY_PRACTICE = "DE_PHYSIOTHERAPY_PRACTICE";
export const DE_MEDICAL_PRACTICE = "DE_MEDICAL_PRACTICE";

/** The practices' kinds (#376), in the order the pages and the data page name them. */
export const DE_PRACTICE_KINDS: readonly string[] = [
	DE_GP_PRACTICE,
	DE_DENTAL_PRACTICE,
	DE_PAEDIATRIC_PRACTICE,
	DE_GYNAECOLOGY_PRACTICE,
	DE_EYE_PRACTICE,
	DE_ENT_PRACTICE,
	DE_DERMATOLOGY_PRACTICE,
	DE_ORTHOPAEDIC_PRACTICE,
	DE_INTERNAL_MEDICINE_PRACTICE,
	DE_UROLOGY_PRACTICE,
	DE_PSYCHOTHERAPY_PRACTICE,
	DE_PHYSIOTHERAPY_PRACTICE,
	DE_MEDICAL_PRACTICE,
];

/** True for a practice of OpenStreetMap's (#376), false for the registers' facilities. */
export const isDePractice = (professionCode: string | null | undefined): boolean =>
	professionCode ? DE_PRACTICE_KINDS.includes(professionCode) : false;

/** Profession codes of the German facilities and their listing. */
export const DE_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[DE_HOSPITAL]: { slug: "krankenhaeuser", enabled: true },
	[DE_PSYCHIATRIC_HOSPITAL]: { slug: "psychiatrische-kliniken", enabled: true },
	[DE_CHILDRENS_HOSPITAL]: { slug: "kinderkliniken", enabled: true },
	[DE_REHAB_CLINIC]: { slug: "reha-kliniken", enabled: true },
	[DE_PHARMACY]: { slug: "apotheken", enabled: true },
	[DE_CARE_HOME]: { slug: "pflegeheime", enabled: true },
	[DE_HOSPICE]: { slug: "hospize", enabled: true },
	[DE_GP_PRACTICE]: { slug: "hausarztpraxen", enabled: true },
	[DE_DENTAL_PRACTICE]: { slug: "zahnarztpraxen", enabled: true },
	[DE_PAEDIATRIC_PRACTICE]: { slug: "kinderarztpraxen", enabled: true },
	[DE_GYNAECOLOGY_PRACTICE]: { slug: "frauenarztpraxen", enabled: true },
	[DE_EYE_PRACTICE]: { slug: "augenarztpraxen", enabled: true },
	[DE_ENT_PRACTICE]: { slug: "hno-praxen", enabled: true },
	[DE_DERMATOLOGY_PRACTICE]: { slug: "hautarztpraxen", enabled: true },
	[DE_ORTHOPAEDIC_PRACTICE]: { slug: "orthopaedische-praxen", enabled: true },
	[DE_INTERNAL_MEDICINE_PRACTICE]: { slug: "internistische-praxen", enabled: true },
	[DE_UROLOGY_PRACTICE]: { slug: "urologische-praxen", enabled: true },
	[DE_PSYCHOTHERAPY_PRACTICE]: { slug: "psychotherapeutische-praxen", enabled: true },
	[DE_PHYSIOTHERAPY_PRACTICE]: { slug: "physiotherapiepraxen", enabled: true },
	[DE_MEDICAL_PRACTICE]: { slug: "arztpraxen", enabled: true },
};

export const DE_DEFAULT_PROFESSIONS = Object.keys(DE_PROFESSIONS);

/**
 * The kind of a facility in the singular, as its page and cards name it
 * (`taxonomy.profession.*`).
 */
export const DE_KIND_SLUGS: Readonly<Record<string, string>> = {
	[DE_HOSPITAL]: "krankenhaus",
	[DE_PSYCHIATRIC_HOSPITAL]: "psychiatrische-klinik",
	[DE_CHILDRENS_HOSPITAL]: "kinderklinik",
	[DE_REHAB_CLINIC]: "reha-klinik",
	[DE_PHARMACY]: "apotheke",
	// Switzerland's listing slug: the label is shared, and de-DE words it as Germany does.
	[DE_CARE_HOME]: "pflegeheim",
	[DE_HOSPICE]: "hospiz",
	[DE_GP_PRACTICE]: "hausarztpraxis",
	[DE_DENTAL_PRACTICE]: "zahnarztpraxis",
	[DE_PAEDIATRIC_PRACTICE]: "kinderarztpraxis",
	[DE_GYNAECOLOGY_PRACTICE]: "frauenarztpraxis",
	[DE_EYE_PRACTICE]: "augenarztpraxis",
	[DE_ENT_PRACTICE]: "hno-praxis",
	[DE_DERMATOLOGY_PRACTICE]: "hautarztpraxis",
	[DE_ORTHOPAEDIC_PRACTICE]: "orthopaedische-praxis",
	[DE_INTERNAL_MEDICINE_PRACTICE]: "internistische-praxis",
	[DE_UROLOGY_PRACTICE]: "urologische-praxis",
	[DE_PSYCHOTHERAPY_PRACTICE]: "psychotherapeutische-praxis",
	[DE_PHYSIOTHERAPY_PRACTICE]: "physiotherapiepraxis",
	[DE_MEDICAL_PRACTICE]: "arztpraxis",
};

/** Psychiatric and psychosomatic departments: `29xx`, `30xx` (children and adolescents), `31xx`. */
const PSYCHIATRIC_DEPARTMENT = /^(?:29|30|31)\d{2}$/;

/** Children's departments: paediatrics (`10xx`), paediatric cardiology, neonatology, paediatric surgery. */
const CHILDRENS_DEPARTMENT = /^(?:1[0-3]\d{2}|3610)$/;

/** A site name that says psychiatry or psychosomatics (`Psychiatrische Institutsambulanz`, `KJP`). */
const PSYCHIATRIC_NAME =
	/psychiatr|psychosomat|psychotherap|seelische gesundheit|nervenklinik|suchtmedizin|suchtkrank|\bKJP\b|\bPIA\b|institutsambulanz/i;

/** A site name that says children's hospital. */
const CHILDRENS_NAME =
	/kinderklinik|kinderkrankenhaus|kinderhospital|kinderspital|klinik für kinder|kinder- und jugendmedizin|kinderzentrum|perinatalzentrum|neonatolog/i;

/** Neurology (`28xx`): a psychiatric hospital's second department as often as not. */
const NEUROLOGY_DEPARTMENT = /^28\d{2}$/;

/**
 * The departments of a hospital for adults: internal medicine (`01xx`–`09xx`), general surgery
 * (`15xx`), gynaecology and obstetrics (`24xx`, `25xx`), general psychiatry (`29xx`). A children's
 * hospital has none.
 */
const ADULT_DEPARTMENT = /^(?:0[1-9]|15|24|25|29)\d{2}$/;

/** A hospital's or a site's name that says it is a children's hospital, not a ward of one. */
const CHILDRENS_HOSPITAL_NAME =
	/kinderklinik|kinderkrankenhaus|kinderhospital|kinderspital|klinik für kinder/i;

/**
 * The kind of a hospital site: psychiatric when every department is psychiatric or
 * psychosomatic, or neurology beside them (a psychiatric specialist hospital with its neurology:
 * `Asklepios Fachklinikum Teupitz`, 2800 and 2900, #357); a children's hospital when every one is
 * a children's department, or when its name says so, one of them is and none is an adult's (the
 * surgical, ENT and child psychiatry departments of `AKK Altonaer Kinderkrankenhaus`, #357); else
 * a hospital. A site without departments is told by its names (the hospital's and the site's).
 */
export function deHospitalKind(departments: readonly string[], names: string): string {
	if (departments.length > 0) {
		if (departments.every((code) => PSYCHIATRIC_DEPARTMENT.test(code))) {
			return DE_PSYCHIATRIC_HOSPITAL;
		}
		if (departments.every((code) => CHILDRENS_DEPARTMENT.test(code))) return DE_CHILDRENS_HOSPITAL;
		if (
			departments.some((code) => PSYCHIATRIC_DEPARTMENT.test(code)) &&
			departments.every(
				(code) => PSYCHIATRIC_DEPARTMENT.test(code) || NEUROLOGY_DEPARTMENT.test(code),
			)
		) {
			return DE_PSYCHIATRIC_HOSPITAL;
		}
		if (
			CHILDRENS_HOSPITAL_NAME.test(names) &&
			departments.some((code) => CHILDRENS_DEPARTMENT.test(code)) &&
			!departments.some((code) => ADULT_DEPARTMENT.test(code))
		) {
			return DE_CHILDRENS_HOSPITAL;
		}
		return DE_HOSPITAL;
	}
	if (PSYCHIATRIC_NAME.test(names)) return DE_PSYCHIATRIC_HOSPITAL;
	if (CHILDRENS_NAME.test(names)) return DE_CHILDRENS_HOSPITAL;
	return DE_HOSPITAL;
}

/** Listing slug of a German facility: its kind's (no specialty decides a listing). */
export function deListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return DE_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every German listing slug. */
export function allDeListingSlugs(): Set<string> {
	return new Set(Object.values(DE_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the German labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allDeTaxonomySlugs(): Set<string> {
	return new Set([...allDeListingSlugs(), ...Object.values(DE_KIND_SLUGS)]);
}

const DE_LISTING_SLUGS: ReadonlySet<string> = allDeListingSlugs();

/**
 * First URL segments of the German pages that can never be a listing slug: the German route
 * segments of the market (`/de/einrichtung/…`, `/de/verzeichnis`) and the technical ones.
 */
export const DE_RESERVED_SEGMENTS = [
	"einrichtung",
	"organisation",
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

/** True when `slug` can be served as a German listing page. */
export function isDeListingSlug(slug: string): boolean {
	return !(DE_RESERVED_SEGMENTS as readonly string[]).includes(slug) && DE_LISTING_SLUGS.has(slug);
}

/** The profession code whose listing a slug is (`apotheken` → `DE_PHARMACY`), if any. */
export function deProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(DE_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

/** The kind slug of a German facility's profession (`DE_PHARMACY` → `apotheke`), if any. */
export function deKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (DE_KIND_SLUGS[professionCode] ?? null) : null;
}

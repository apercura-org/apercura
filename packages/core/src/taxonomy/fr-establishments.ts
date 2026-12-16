/**
 * France's establishments (#323): the FINESS+ geographic establishments (`ege`) that a patient
 * can visit or contact, each a page of its own (`/fr/etablissement/{slug}`), listed by kind
 * (`/fr/pharmacie/69-rhone/lyon`), whether or not a practitioner of the registry works there.
 *
 * A kind gathers FINESS categories (`categorieentiteGeographiqueExercice`, nomenclature TRE_R66
 * "CategorieEtablissement", version of 2026-11-02, https://mos.esante.gouv.fr/NOS/). Only the
 * places of care that receive the public are kept; legal entities (`pmej`), head offices,
 * coordination bodies, home services without public reception, residential and educational
 * social care, schools and administrations are left out. Why each category is in or out:
 * docs/data-import.md, "FINESS establishments".
 *
 * The page's subject is a row of `directory.practitioners` under the scheme `FR-FINESS`, keyed by
 * the FINESS ET number, with the establishment's name in `last_name` and the kind as its
 * profession (`FR_PHARMACY`…), whose listing slug is the kind's. Labels live in the catalogs:
 * `taxonomy.listing.{slug}` (the listing) and `taxonomy.profession.{slug}` (one establishment).
 */
import type { PracticeKind } from "./types";

/** The schema.org type of an establishment's page (`Pharmacy`, `Hospital`…). */
export type FrEstablishmentSchemaType =
	| "Pharmacy"
	| "Hospital"
	| "MedicalClinic"
	| "DiagnosticLab"
	| "MedicalOrganization";

export type FrEstablishmentKind = {
	/** Listing slug of the kind (French, singular as every French listing). */
	readonly slug: string;
	/** FINESS categories (TRE_R66) of the kind, the main one first. */
	readonly categories: readonly string[];
	/** How the place is presented: a hospital's next step, or a centre's. */
	readonly practiceKind: Extract<PracticeKind, "health_center" | "hospital">;
	readonly schemaType: FrEstablishmentSchemaType;
};

/** The identifier scheme of an establishment's page: its FINESS ET number. */
export const FR_FINESS_SCHEME = "FR-FINESS";

/** The site source of an establishment's own place (`sites.source`, keyed by FINESS ET). */
export const FR_FINESS_SITE_SOURCE = "finess";

/**
 * The kinds of establishments, by profession code. Open counts of the FINESS+ daily file of
 * 2 December 2026 in docs/data-import.md.
 */
export const FR_ESTABLISHMENT_KINDS = {
	// Pharmacies d'officine, mutualistes and minières, and the antennes of an officine. Not the
	// propharmacies (627): a doctor's dispensary, inside the practice.
	FR_PHARMACY: {
		slug: "pharmacie",
		categories: ["620", "629", "628", "641"],
		practiceKind: "health_center",
		schemaType: "Pharmacy",
	},
	// Laboratoires de biologie médicale (611), those without electronic billing (612) and the few
	// laboratories of the former category (610).
	FR_LABORATORY: {
		slug: "laboratoire",
		categories: ["611", "612", "610"],
		practiceKind: "health_center",
		schemaType: "DiagnosticLab",
	},
	// schema.org has no type for a nursing home: a medical organisation.
	FR_NURSING_HOME: {
		slug: "ehpad",
		categories: ["500"],
		practiceKind: "health_center",
		schemaType: "MedicalOrganization",
	},
	FR_HEALTH_CENTRE: {
		slug: "centre-de-sante",
		categories: ["124", "439"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	FR_MULTIPROFESSIONAL_PRACTICE: {
		slug: "maison-de-sante",
		categories: ["603"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	FR_CMP: {
		slug: "centre-medico-psychologique",
		categories: ["156"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	FR_CMPP: {
		slug: "centre-medico-psycho-pedagogique",
		categories: ["189"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	// Centres hospitaliers régionaux (101), centres hospitaliers (355, 106 the former hôpitaux
	// locaux), the armed forces' hospitals (114) and the cancer centres (131).
	FR_HOSPITAL: {
		slug: "hopital",
		categories: ["355", "101", "106", "114", "131"],
		practiceKind: "hospital",
		schemaType: "Hospital",
	},
	// Private clinics: multidisciplinary (365), surgical (128), medical (129), obstetric (122), and
	// medical and rehabilitation care (109).
	FR_CLINIC: {
		slug: "clinique",
		categories: ["365", "128", "129", "122", "109"],
		practiceKind: "hospital",
		schemaType: "Hospital",
	},
	// Public psychiatric hospitals (292) and private psychiatric clinics (161).
	FR_PSYCHIATRIC_HOSPITAL: {
		slug: "hopital-psychiatrique",
		categories: ["292", "161"],
		practiceKind: "hospital",
		schemaType: "Hospital",
	},
	// Dialysis centres (141) and the units of the alternatives to in-centre dialysis (146).
	FR_DIALYSIS: {
		slug: "centre-de-dialyse",
		categories: ["141", "146"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	// Protection maternelle et infantile (223) and its child health consultations (230).
	FR_PMI: {
		slug: "centre-de-pmi",
		categories: ["223", "230"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	// CSAPA (197) and CAARUD (178).
	FR_ADDICTION: {
		slug: "centre-d-addictologie",
		categories: ["197", "178"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	// Centres de santé sexuelle (228, the former planning familial) and CeGIDD (638).
	FR_SEXUAL_HEALTH: {
		slug: "centre-de-sante-sexuelle",
		categories: ["228", "638"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
	// Lieux de soins non programmés (617): walk-in care without an appointment.
	FR_URGENT_CARE: {
		slug: "soins-non-programmes",
		categories: ["617"],
		practiceKind: "health_center",
		schemaType: "MedicalClinic",
	},
} as const satisfies Readonly<Record<string, FrEstablishmentKind>>;

export type FrEstablishmentProfession = keyof typeof FR_ESTABLISHMENT_KINDS;

const KINDS = Object.entries(FR_ESTABLISHMENT_KINDS) as [
	FrEstablishmentProfession,
	FrEstablishmentKind,
][];

/** The profession of every FINESS category kept (`620` → `FR_PHARMACY`). */
export const FR_FINESS_CATEGORY_PROFESSIONS: Readonly<Record<string, FrEstablishmentProfession>> =
	Object.fromEntries(
		KINDS.flatMap(([code, kind]) => kind.categories.map((category) => [category, code])),
	);

/** The profession of an establishment of a FINESS category, or null when it is left out. */
export function frEstablishmentProfessionOf(
	category: string | null | undefined,
): FrEstablishmentProfession | null {
	return category ? (FR_FINESS_CATEGORY_PROFESSIONS[category] ?? null) : null;
}

/** True for the profession of an establishment's page (`FR_PHARMACY`), not a practitioner's. */
export function isFrEstablishmentProfession(
	code: string | null | undefined,
): code is FrEstablishmentProfession {
	return Boolean(code && Object.hasOwn(FR_ESTABLISHMENT_KINDS, code));
}

/**
 * The establishments a person in charge may claim and manage: the health centres and the maisons de
 * santé, where practitioners work together. The other kinds keep their register's facts only.
 */
export const FR_STRUCTURE_PROFESSIONS = [
	"FR_HEALTH_CENTRE",
	"FR_MULTIPROFESSIONAL_PRACTICE",
] as const satisfies readonly FrEstablishmentProfession[];

/** True for the profession of an establishment its own team may manage. */
export function isFrStructureProfession(code: string | null | undefined): boolean {
	return (FR_STRUCTURE_PROFESSIONS as readonly (string | null | undefined)[]).includes(code);
}

/** The schema.org type of an establishment's page (`FR_PHARMACY` → `Pharmacy`), or null. */
export function frEstablishmentSchemaTypeOf(
	code: string | null | undefined,
): FrEstablishmentSchemaType | null {
	return isFrEstablishmentProfession(code) ? FR_ESTABLISHMENT_KINDS[code].schemaType : null;
}

/** The listing slugs of the establishments' kinds. */
export const FR_ESTABLISHMENT_LISTING_SLUGS: readonly string[] = KINDS.map(([, kind]) => kind.slug);

const ESTABLISHMENT_SLUGS: ReadonlySet<string> = new Set(FR_ESTABLISHMENT_LISTING_SLUGS);

/** True for the listing of a kind of establishment (`pharmacie`), not of a profession. */
export function isFrEstablishmentListingSlug(slug: string | null | undefined): boolean {
	return Boolean(slug && ESTABLISHMENT_SLUGS.has(slug));
}

/** The kind of an establishment's listing (`pharmacie` → its kind), or null. */
export function frEstablishmentKindOfListing(
	slug: string | null | undefined,
): FrEstablishmentKind | null {
	return KINDS.find(([, kind]) => kind.slug === slug)?.[1] ?? null;
}

/** The profession of an establishment's listing (`pharmacie` → `FR_PHARMACY`), or undefined. */
export function frEstablishmentProfessionOfListing(
	slug: string | null | undefined,
): FrEstablishmentProfession | undefined {
	return KINDS.find(([, kind]) => kind.slug === slug)?.[0];
}

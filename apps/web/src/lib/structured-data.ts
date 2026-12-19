import { isHrDerivedScheme } from "@apercura/core";
import type { FrEstablishmentSchemaType } from "@apercura/core/taxonomy";
import {
	HR_DENTIST,
	HR_FAMILY_DOCTOR,
	HR_GYNAECOLOGIST,
	HR_PAEDIATRICIAN,
	isProtectedTitle,
	SI_CHILDREN_DOCTOR,
	SI_DENTIST,
	SI_FAMILY_DOCTOR,
	SI_GYNAECOLOGIST,
} from "@apercura/core/taxonomy";
import type {
	BreadcrumbList,
	CategoryCode,
	Dentist,
	DiagnosticLab,
	GeoCoordinates,
	Graph,
	Hospital,
	IndividualPhysician,
	ItemList,
	LocalBusiness,
	MedicalBusiness,
	MedicalClinic,
	MedicalOrganization,
	MedicalSpecialty,
	OpeningHoursSpecification,
	Organization,
	Person,
	Pharmacy,
	PhysiciansOffice,
	PostalAddress,
	PropertyValue,
	ReserveAction,
	Thing,
	WebPage,
	WebSite,
} from "schema-dts";

/*
 * schema.org structured data of the public pages, as one `@graph` per page
 * whose entities link to each other through stable `@id`s (the canonical URL
 * plus a fragment). Google has no "doctor" rich result, so practitioners and
 * places follow the LocalBusiness requirements (name, address; telephone and
 * geo recommended).
 *
 * Deontology (R.4127-19-1): only registry facts and what the owner states. No
 * `aggregateRating`, `review` or any comparison is ever emitted, and opening
 * hours only come from the owner, or, for a pharmacy on duty, from a source
 * that states them: its authority's rota and the law that sets the rota's hours
 * (`dutyListNode`), each slot dated.
 *
 * Every builder is pure and takes absolute URLs, so it is unit-tested without
 * Next.js.
 */

/** Fragment identifiers of the graph's entities. */
export const ids = {
	website: (origin: string) => `${origin}/#website`,
	organization: (origin: string) => `${origin}/#organization`,
	webPage: (url: string) => `${url}#webpage`,
	breadcrumb: (url: string) => `${url}#breadcrumb`,
	list: (url: string) => `${url}#list`,
	practitioner: (url: string) => `${url}#practitioner`,
	/** An establishment's page, and a practice page whose subject is an organisation. */
	establishment: (url: string) => `${url}#establishment`,
	site: (url: string, siteId: number) => `${url}#site-${siteId}`,
	/** A pharmacy on duty without a page of its own, by its rota's key. */
	dutyPharmacy: (url: string, key: string) =>
		`${url}#pharmacy-${key.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
};

const ref = (id: string) => ({ "@id": id });

/** One graph per page; empty values are dropped so the output stays minimal and stable. */
export function graph(nodes: readonly Thing[]): Graph {
	return { "@context": "https://schema.org", "@graph": nodes.map(compact) as Thing[] };
}

/** Removes `undefined`, `null`, empty strings and empty arrays, recursively. */
function compact<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map(compact).filter((item) => !isEmpty(item)) as T;
	}
	if (value && typeof value === "object") {
		const entries = Object.entries(value)
			.map(([key, item]) => [key, compact(item)] as const)
			.filter(([, item]) => !isEmpty(item));
		return Object.fromEntries(entries) as T;
	}
	return value;
}

function isEmpty(value: unknown): boolean {
	return (
		value === undefined ||
		value === null ||
		value === "" ||
		(Array.isArray(value) && value.length === 0)
	);
}

/** Coordinates with six decimals (about 10 cm), printed as text so no decimal is ever dropped. */
export function geoCoordinates(coordinates: { lat: number; lon: number }): GeoCoordinates {
	return {
		"@type": "GeoCoordinates",
		latitude: coordinates.lat.toFixed(6),
		longitude: coordinates.lon.toFixed(6),
	};
}

export type AddressInput = {
	addressLine: string | null;
	addressComplement: string | null;
	postcode: string | null;
	placeName: string | null;
	/** ISO 3166-1 alpha-2 country of the address (the page's market); France when absent. */
	country?: string;
};

export function postalAddress(address: AddressInput): PostalAddress {
	return {
		"@type": "PostalAddress",
		streetAddress:
			[address.addressLine, address.addressComplement].filter(Boolean).join(", ") || undefined,
		postalCode: address.postcode ?? undefined,
		addressLocality: address.placeName ?? undefined,
		addressCountry: address.country ?? "FR",
	};
}

/** A telephone number only when it is already E.164 (`+33…`). */
function e164(phone: string | null | undefined): string | undefined {
	return phone && /^\+[1-9]\d{6,14}$/.test(phone) ? phone : undefined;
}

/** ISCO-08 unit groups of the professions published as a `Person` with an `Occupation`. */
const ISCO_CATEGORIES: Readonly<Record<string, string>> = {
	"50": "2222",
	"60": "2221",
	"69": "2221",
	// #290: physiotherapists; health professionals not elsewhere classified (podiatrists);
	// audiologists and speech therapists; optometrists and ophthalmic opticians (orthoptists).
	"70": "2264",
	"80": "2269",
	"91": "2266",
	"92": "2267",
	// Osteopaths, chiropractors, occupational therapists and psychomotor therapists: ISCO-08 2269
	// names them among its "not elsewhere classified" unit group; psychologists and
	// psychotherapists 2634 (psychologists); dietitians 2265 (dieticians and nutritionists); foot
	// orthotists 3214 (medical and dental prosthetic technicians, orthotic ones included).
	"71": "2269",
	"72": "2634",
	"73": "2269",
	"82": "3214",
	"93": "2634",
	"94": "2269",
	"95": "2265",
	"96": "2269",
};

/** The ISCO-08 unit group of a profession as a `CategoryCode` naming its code set. */
function iscoCategory(professionCode: string): CategoryCode | undefined {
	const code = ISCO_CATEGORIES[professionCode];
	return code
		? {
				"@type": "CategoryCode",
				codeValue: code,
				inCodeSet: { "@type": "CategoryCodeSet", name: "ISCO-08" },
			}
		: undefined;
}

/** Listing slugs whose meaning matches a schema.org `MedicalSpecialty` exactly. */
const MEDICAL_SPECIALTIES: Record<string, readonly MedicalSpecialty[]> = {
	anatomopathologiste: ["https://schema.org/Pathology"],
	"anesthesiste-reanimateur": ["https://schema.org/Anesthesia"],
	"biologiste-medical": ["https://schema.org/LaboratoryScience"],
	cardiologue: ["https://schema.org/Cardiovascular"],
	"chirurgien-dentiste": ["https://schema.org/Dentistry"],
	"chirurgien-general": ["https://schema.org/Surgical"],
	"chirurgien-maxillo-facial": ["https://schema.org/Surgical"],
	"chirurgien-oral": ["https://schema.org/Dentistry", "https://schema.org/Surgical"],
	"chirurgien-orthopediste": ["https://schema.org/Surgical", "https://schema.org/Musculoskeletal"],
	"chirurgien-pediatrique": ["https://schema.org/Surgical", "https://schema.org/Pediatric"],
	"chirurgien-plasticien": ["https://schema.org/PlasticSurgery"],
	"chirurgien-thoracique-et-cardiovasculaire": [
		"https://schema.org/Surgical",
		"https://schema.org/Cardiovascular",
	],
	"chirurgien-vasculaire": ["https://schema.org/Surgical", "https://schema.org/Cardiovascular"],
	"chirurgien-visceral": ["https://schema.org/Surgical"],
	dermatologue: ["https://schema.org/Dermatology"],
	endocrinologue: ["https://schema.org/Endocrine"],
	"gastro-enterologue": ["https://schema.org/Gastroenterologic"],
	geneticien: ["https://schema.org/Genetic"],
	geriatre: ["https://schema.org/Geriatric"],
	gynecologue: ["https://schema.org/Gynecologic"],
	"gynecologue-obstetricien": ["https://schema.org/Gynecologic", "https://schema.org/Obstetric"],
	hematologue: ["https://schema.org/Hematologic"],
	infirmier: ["https://schema.org/Nursing"],
	"infirmier-anesthesiste": ["https://schema.org/Nursing", "https://schema.org/Anesthesia"],
	"infirmier-de-bloc-operatoire": ["https://schema.org/Nursing", "https://schema.org/Surgical"],
	"infirmier-en-pratique-avancee": ["https://schema.org/Nursing"],
	"infirmier-psychiatrique": ["https://schema.org/Nursing", "https://schema.org/Psychiatric"],
	"infirmier-puericulteur": ["https://schema.org/Nursing", "https://schema.org/Pediatric"],
	infectiologue: ["https://schema.org/Infectious"],
	"medecin-de-sante-publique": ["https://schema.org/PublicHealth"],
	"medecin-generaliste": ["https://schema.org/PrimaryCare"],
	"medecin-vasculaire": ["https://schema.org/Cardiovascular"],
	nephrologue: ["https://schema.org/Renal"],
	neurochirurgien: ["https://schema.org/Surgical", "https://schema.org/Neurologic"],
	neurologue: ["https://schema.org/Neurologic"],
	neuropsychiatre: ["https://schema.org/Neurologic", "https://schema.org/Psychiatric"],
	oncologue: ["https://schema.org/Oncologic"],
	ophtalmologue: ["https://schema.org/Ophthalmology"],
	orl: ["https://schema.org/Otolaryngologic"],
	orthodontiste: ["https://schema.org/Dentistry"],
	pediatre: ["https://schema.org/Pediatric"],
	pedopsychiatre: ["https://schema.org/Pediatric", "https://schema.org/Psychiatric"],
	pneumologue: ["https://schema.org/Pulmonary"],
	psychiatre: ["https://schema.org/Psychiatric"],
	radiologue: ["https://schema.org/Radiography"],
	rhumatologue: ["https://schema.org/Rheumatologic"],
	"sage-femme": ["https://schema.org/Midwifery"],
	"specialiste-medecine-bucco-dentaire": ["https://schema.org/Dentistry"],
	stomatologue: ["https://schema.org/Dentistry"],
	urgentiste: ["https://schema.org/Emergency"],
	urologue: ["https://schema.org/Urologic"],
	// Austria (German listing slugs).
	allgemeinmedizin: ["https://schema.org/PrimaryCare"],
	anaesthesiologie: ["https://schema.org/Anesthesia"],
	augenheilkunde: ["https://schema.org/Ophthalmology"],
	chirurgie: ["https://schema.org/Surgical"],
	dermatologie: ["https://schema.org/Dermatology"],
	endokrinologie: ["https://schema.org/Endocrine"],
	frauenheilkunde: ["https://schema.org/Gynecologic", "https://schema.org/Obstetric"],
	gastroenterologie: ["https://schema.org/Gastroenterologic"],
	gefaesschirurgie: ["https://schema.org/Surgical", "https://schema.org/Cardiovascular"],
	"haematologie-und-onkologie": ["https://schema.org/Hematologic", "https://schema.org/Oncologic"],
	"hals-nasen-ohrenheilkunde": ["https://schema.org/Otolaryngologic"],
	herzchirurgie: ["https://schema.org/Surgical", "https://schema.org/Cardiovascular"],
	infektiologie: ["https://schema.org/Infectious"],
	kardiologie: ["https://schema.org/Cardiovascular"],
	kinderchirurgie: ["https://schema.org/Surgical", "https://schema.org/Pediatric"],
	kinderheilkunde: ["https://schema.org/Pediatric"],
	"kinder-und-jugendpsychiatrie": [
		"https://schema.org/Pediatric",
		"https://schema.org/Psychiatric",
	],
	labordiagnostik: ["https://schema.org/LaboratoryScience"],
	"medizinische-genetik": ["https://schema.org/Genetic"],
	"mund-kiefer-gesichtschirurgie": ["https://schema.org/Surgical"],
	nephrologie: ["https://schema.org/Renal"],
	neurochirurgie: ["https://schema.org/Surgical", "https://schema.org/Neurologic"],
	neurologie: ["https://schema.org/Neurologic"],
	orthopaedie: ["https://schema.org/Musculoskeletal"],
	pathologie: ["https://schema.org/Pathology"],
	"plastische-chirurgie": ["https://schema.org/PlasticSurgery"],
	pneumologie: ["https://schema.org/Pulmonary"],
	psychiatrie: ["https://schema.org/Psychiatric"],
	radiologie: ["https://schema.org/Radiography"],
	rheumatologie: ["https://schema.org/Rheumatologic"],
	thoraxchirurgie: ["https://schema.org/Surgical"],
	unfallchirurgie: ["https://schema.org/Surgical", "https://schema.org/Musculoskeletal"],
	urologie: ["https://schema.org/Urologic"],
	zahnaerzte: ["https://schema.org/Dentistry"],
	// The United Kingdom's practices.
	"gp-practices": ["https://schema.org/PrimaryCare"],
	"dental-practices": ["https://schema.org/Dentistry"],
	// Czechia's facilities (Czech listing slugs).
	"prakticky-lekar": ["https://schema.org/PrimaryCare"],
	"detsky-lekar": ["https://schema.org/Pediatric", "https://schema.org/PrimaryCare"],
	"zubni-lekar": ["https://schema.org/Dentistry"],
	ortodontista: ["https://schema.org/Dentistry"],
	gynekolog: ["https://schema.org/Gynecologic", "https://schema.org/Obstetric"],
	"ocni-lekar": ["https://schema.org/Ophthalmology"],
	psychiatr: ["https://schema.org/Psychiatric"],
	"detsky-psychiatr": ["https://schema.org/Pediatric", "https://schema.org/Psychiatric"],
	ortoped: ["https://schema.org/Musculoskeletal"],
	"plasticky-chirurg": ["https://schema.org/PlasticSurgery"],
	"cevni-chirurg": ["https://schema.org/Surgical", "https://schema.org/Cardiovascular"],
	neurochirurg: ["https://schema.org/Surgical", "https://schema.org/Neurologic"],
	chirurg: ["https://schema.org/Surgical"],
	dermatolog: ["https://schema.org/Dermatology"],
	neurolog: ["https://schema.org/Neurologic"],
	"rehabilitacni-lekar": ["https://schema.org/Physiotherapy"],
	fyzioterapeut: ["https://schema.org/Physiotherapy"],
	endokrinolog: ["https://schema.org/Endocrine"],
	"usni-nosni-krcni": ["https://schema.org/Otolaryngologic"],
	kardiolog: ["https://schema.org/Cardiovascular"],
	urolog: ["https://schema.org/Urologic"],
	pneumolog: ["https://schema.org/Pulmonary"],
	gastroenterolog: ["https://schema.org/Gastroenterologic"],
	revmatolog: ["https://schema.org/Rheumatologic"],
	onkolog: ["https://schema.org/Oncologic"],
	nefrolog: ["https://schema.org/Renal"],
	genetik: ["https://schema.org/Genetic"],
	radiolog: ["https://schema.org/Radiography"],
	anesteziolog: ["https://schema.org/Anesthesia"],
	lekarna: ["https://schema.org/PharmacySpecialty"],
	"porodni-asistentka": ["https://schema.org/Midwifery"],
	psycholog: ["https://schema.org/Psychiatric"],
	logoped: ["https://schema.org/SpeechPathology"],
	"domaci-pece": ["https://schema.org/Nursing"],
	// Spain's centres (Spanish listing slugs).
	"centros-de-salud": ["https://schema.org/PrimaryCare"],
	"medicina-general": ["https://schema.org/PrimaryCare"],
	dentistas: ["https://schema.org/Dentistry"],
	farmacias: ["https://schema.org/PharmacySpecialty"],
	pediatras: ["https://schema.org/Pediatric"],
	ginecologos: ["https://schema.org/Gynecologic", "https://schema.org/Obstetric"],
	oftalmologos: ["https://schema.org/Ophthalmology"],
	dermatologos: ["https://schema.org/Dermatology"],
	traumatologos: ["https://schema.org/Musculoskeletal"],
	otorrinos: ["https://schema.org/Otolaryngologic"],
	cardiologos: ["https://schema.org/Cardiovascular"],
	urologos: ["https://schema.org/Urologic"],
	digestologos: ["https://schema.org/Gastroenterologic"],
	neurocirujanos: ["https://schema.org/Surgical", "https://schema.org/Neurologic"],
	neurologos: ["https://schema.org/Neurologic"],
	endocrinos: ["https://schema.org/Endocrine"],
	neumologos: ["https://schema.org/Pulmonary"],
	reumatologos: ["https://schema.org/Rheumatologic"],
	nefrologos: ["https://schema.org/Renal"],
	oncologos: ["https://schema.org/Oncologic"],
	hematologos: ["https://schema.org/Hematologic"],
	"cirujanos-vasculares": ["https://schema.org/Surgical", "https://schema.org/Cardiovascular"],
	"cirujanos-plasticos": ["https://schema.org/PlasticSurgery"],
	"cirujanos-maxilofaciales": ["https://schema.org/Surgical"],
	geneticistas: ["https://schema.org/Genetic"],
	radiologos: ["https://schema.org/Radiography"],
	geriatras: ["https://schema.org/Geriatric"],
	"medicos-rehabilitadores": ["https://schema.org/Physiotherapy"],
	anestesiologos: ["https://schema.org/Anesthesia"],
	cirujanos: ["https://schema.org/Surgical"],
	psiquiatras: ["https://schema.org/Psychiatric"],
	psicologos: ["https://schema.org/Psychiatric"],
	logopedas: ["https://schema.org/SpeechPathology"],
	matronas: ["https://schema.org/Midwifery"],
	podologos: ["https://schema.org/Podiatric"],
	nutricionistas: ["https://schema.org/DietNutrition"],
	fisioterapeutas: ["https://schema.org/Physiotherapy"],
	enfermeria: ["https://schema.org/Nursing"],
	// Italy's places (Italian listing slugs).
	farmacie: ["https://schema.org/PharmacySpecialty"],
	parafarmacie: ["https://schema.org/PharmacySpecialty"],
	"laboratori-analisi": ["https://schema.org/LaboratoryScience"],
	rsa: ["https://schema.org/Geriatric", "https://schema.org/Nursing"],
	consultori: ["https://schema.org/Obstetric", "https://schema.org/Pediatric"],
	"salute-mentale": ["https://schema.org/Psychiatric"],
	serd: ["https://schema.org/Psychiatric"],
	"guardia-medica": ["https://schema.org/PrimaryCare"],
	// The Netherlands' GP out-of-hours posts (a Dutch listing slug).
	huisartsenpost: ["https://schema.org/PrimaryCare"],
	"centri-riabilitazione": ["https://schema.org/Physiotherapy"],
	// Germany's facilities (German listing slugs).
	"psychiatrische-kliniken": ["https://schema.org/Psychiatric"],
	kinderkliniken: ["https://schema.org/Pediatric"],
	"reha-kliniken": ["https://schema.org/Physiotherapy"],
	apotheken: ["https://schema.org/PharmacySpecialty"],
	// Switzerland's facilities (Swiss listing slugs).
	apotheke: ["https://schema.org/PharmacySpecialty"],
	"psychiatrische-klinik": ["https://schema.org/Psychiatric"],
	geburtshaus: ["https://schema.org/Obstetric"],
	// Poland's establishments (Polish listing slugs).
	"przychodnie-poz": ["https://schema.org/PrimaryCare"],
	"nocna-pomoc-lekarska": ["https://schema.org/PrimaryCare"],
	stomatologia: ["https://schema.org/Dentistry"],
	rehabilitacja: ["https://schema.org/Physiotherapy"],
	"pielegniarki-i-polozne": ["https://schema.org/Nursing", "https://schema.org/Midwifery"],
	"zaklady-opiekuncze": ["https://schema.org/Nursing"],
	"leczenie-uzaleznien": ["https://schema.org/Psychiatric"],
	"poradnie-ginekologiczne": ["https://schema.org/Gynecologic", "https://schema.org/Obstetric"],
	"poradnie-okulistyczne": ["https://schema.org/Ophthalmology"],
	"poradnie-leczenia-uzaleznien": ["https://schema.org/Psychiatric"],
	"poradnie-zdrowia-psychicznego": ["https://schema.org/Psychiatric"],
	"poradnie-psychologiczne": ["https://schema.org/Psychiatric"],
	"poradnie-logopedyczne": ["https://schema.org/SpeechPathology"],
	"poradnie-ortopedyczne": ["https://schema.org/Musculoskeletal"],
	"poradnie-dermatologiczne": ["https://schema.org/Dermatology"],
	"poradnie-laryngologiczne": ["https://schema.org/Otolaryngologic"],
	"poradnie-kardiologiczne": ["https://schema.org/Cardiovascular"],
	"poradnie-urologiczne": ["https://schema.org/Urologic"],
	"poradnie-diabetologiczne": ["https://schema.org/Endocrine"],
	"poradnie-endokrynologiczne": ["https://schema.org/Endocrine"],
	"poradnie-gastroenterologiczne": ["https://schema.org/Gastroenterologic"],
	"poradnie-chorob-pluc": ["https://schema.org/Pulmonary"],
	"poradnie-reumatologiczne": ["https://schema.org/Rheumatologic"],
	"poradnie-onkologiczne": ["https://schema.org/Oncologic"],
	"poradnie-nefrologiczne": ["https://schema.org/Renal"],
	"poradnie-neurologiczne": ["https://schema.org/Neurologic"],
	"poradnie-chirurgiczne": ["https://schema.org/Surgical"],
	"poradnie-pediatryczne": ["https://schema.org/Pediatric"],
	// Ireland's facilities (Irish listing slugs).
	pharmacy: ["https://schema.org/PharmacySpecialty"],
	"health-centres": ["https://schema.org/PrimaryCare"],
	// Finland's public service locations (Finnish listing slugs).
	paivystys: ["https://schema.org/Emergency"],
	terveysasemat: ["https://schema.org/PrimaryCare"],
	hammashoitolat: ["https://schema.org/Dentistry"],
	neuvolat: ["https://schema.org/Obstetric", "https://schema.org/Pediatric"],
	// Malta's community pharmacies (Maltese listing slug).
	"community-pharmacies": ["https://schema.org/PharmacySpecialty"],
	"mielenterveys-ja-paihdepalvelut": ["https://schema.org/Psychiatric"],
	kuntoutus: ["https://schema.org/Physiotherapy"],
	"laboratoriot-ja-kuvantaminen": [
		"https://schema.org/LaboratoryScience",
		"https://schema.org/Radiography",
	],
	// Lithuania's institutions (Lithuanian listing slugs).
	"seimos-medicina": ["https://schema.org/PrimaryCare"],
	"odontologijos-klinikos": ["https://schema.org/Dentistry"],
	"psichikos-sveikatos-centrai": ["https://schema.org/Psychiatric"],
	reabilitacija: ["https://schema.org/Physiotherapy"],
	slauga: ["https://schema.org/Nursing"],
	laboratorijos: ["https://schema.org/LaboratoryScience"],
	"optometrijos-kabinetai": ["https://schema.org/Optometric"],
	// Slovenia's personal doctors (Slovenian listing slugs).
	"druzinski-zdravnik": ["https://schema.org/PrimaryCare"],
	"otroski-zdravnik": ["https://schema.org/Pediatric"],
	ginekolog: ["https://schema.org/Gynecologic"],
	zobozdravnik: ["https://schema.org/Dentistry"],
	// Croatia's contracted doctors (Croatian listing slugs).
	"obiteljska-medicina": ["https://schema.org/PrimaryCare"],
	pedijatrija: ["https://schema.org/Pediatric"],
	ginekologija: ["https://schema.org/Gynecologic"],
	"dentalna-medicina": ["https://schema.org/Dentistry"],
	// Croatia's contracted institutions (Croatian listing slugs; outpatient specialist care has many).
	"fizikalna-terapija-u-kuci": ["https://schema.org/Physiotherapy"],
	"zdravstvena-njega-u-kuci": ["https://schema.org/Nursing"],
	laboratoriji: ["https://schema.org/LaboratoryScience"],
	ljekarne: ["https://schema.org/PharmacySpecialty"],
	// Slovakia's facilities (Slovak listing slugs).
	"vseobecni-lekari-pre-dospelych": ["https://schema.org/PrimaryCare"],
	"vseobecni-lekari-pre-deti-a-dorast": [
		"https://schema.org/PrimaryCare",
		"https://schema.org/Pediatric",
	],
	"gynekologicke-ambulancie": ["https://schema.org/Gynecologic"],
	"zubne-ambulancie": ["https://schema.org/Dentistry"],
	"interne-ambulancie": ["https://schema.org/PrimaryCare"],
	"ocne-ambulancie": ["https://schema.org/Ophthalmology"],
	"chirurgicke-ambulancie": ["https://schema.org/Surgical"],
	"fyziatria-a-rehabilitacia": ["https://schema.org/Physiotherapy"],
	"neurologicke-ambulancie": ["https://schema.org/Neurologic"],
	"psychiatricke-ambulancie": ["https://schema.org/Psychiatric"],
	"ortopedicke-ambulancie": ["https://schema.org/Musculoskeletal"],
	"kozne-ambulancie": ["https://schema.org/Dermatology"],
	"kardiologicke-ambulancie": ["https://schema.org/Cardiovascular"],
	"orl-ambulancie": ["https://schema.org/Otolaryngologic"],
	"pohotovostne-sluzby": ["https://schema.org/Emergency"],
	"laboratoria-a-zobrazovacie-vysetrenia": [
		"https://schema.org/LaboratoryScience",
		"https://schema.org/Radiography",
	],
	"domaca-osetrovatelska-starostlivost": ["https://schema.org/Nursing"],
	lekarne: ["https://schema.org/PharmacySpecialty"],
	// Sweden's facilities (Swedish listing slugs).
	apoteken: ["https://schema.org/PharmacySpecialty"],
	vardcentraler: ["https://schema.org/PrimaryCare"],
	// Denmark's pharmacies and their branches (the Danish listing slug).
	apoteker: ["https://schema.org/PharmacySpecialty"],
	// Iceland's pharmacies and their branches, and its medical centres (Icelandic listing slugs).
	lyfjabudir: ["https://schema.org/PharmacySpecialty"],
	lyfjautibu: ["https://schema.org/PharmacySpecialty"],
};

/**
 * The schema.org specialties of a listing slug, or none: `medicalSpecialty`
 * only takes the enumeration, a free-text value is a validator error.
 */
export function medicalSpecialtiesOf(listingSlug: string | null | undefined): MedicalSpecialty[] {
	return listingSlug ? [...(MEDICAL_SPECIALTIES[listingSlug] ?? [])] : [];
}

const one = <T>(values: readonly T[]): T | readonly T[] | undefined =>
	values.length === 0 ? undefined : values.length === 1 ? values[0] : values;

// ---------------------------------------------------------------- site-wide

export type SiteInput = {
	origin: string;
	name: string;
	/** Absolute logo URL (square PNG, at least 112 px). */
	logo: string;
	/** Profiles of Apercura on other sites (its public source repository). */
	sameAs: readonly string[];
};

/**
 * The `WebSite` and its publishing `Organization`, printed on the homes: the international one
 * (`/`, the site's home page, where Google reads the site name) and France's (`/fr`). Both
 * print the same two nodes: an `@id` names one entity, so nothing in them depends on the page's
 * language. No `SearchAction`: Google retired the sitelinks search box in November 2024 and the
 * search pages are disallowed in robots.txt.
 */
export function siteNodes(input: SiteInput): Thing[] {
	const website: WebSite = {
		"@type": "WebSite",
		"@id": ids.website(input.origin),
		url: `${input.origin}/`,
		name: input.name,
		publisher: ref(ids.organization(input.origin)),
	};
	return [website, organizationNode(input)].map(compact);
}

/**
 * The publishing `Organization` alone, logo included: the homes print it with the `WebSite`,
 * a guide beside its `Article` (whose publisher it is), always whole, since an `@id` names one
 * entity.
 */
export function organizationNode(input: SiteInput): Organization {
	return compact({
		"@type": "Organization",
		"@id": ids.organization(input.origin),
		name: input.name,
		url: `${input.origin}/`,
		logo: {
			"@type": "ImageObject",
			"@id": `${input.origin}/#logo`,
			url: input.logo,
			contentUrl: input.logo,
			width: "512",
			height: "512",
		},
		sameAs: [...input.sameAs],
	} as Organization);
}

export type WebPageInput = {
	url: string;
	origin: string;
	name: string;
	description?: string;
	language: string;
	/** `CollectionPage` for listings and hubs, `AboutPage` for the about page. */
	type?: "WebPage" | "CollectionPage" | "AboutPage";
	hasBreadcrumb?: boolean;
	/** `@id` of the page's main entity (practitioner, establishment, list). */
	mainEntity?: string;
	/** YYYY-MM-DD of the last change of the facts shown. */
	dateModified?: string;
	/**
	 * Whether the page prints the site's `WebSite` (the homes, `siteNodes`): only then does it say
	 * it is part of it, so that no page refers to an entity its graph does not hold.
	 */
	partOfSite?: boolean;
};

export function webPageNode(input: WebPageInput): WebPage {
	return compact({
		"@type": input.type ?? "WebPage",
		"@id": ids.webPage(input.url),
		url: input.url,
		name: input.name,
		description: input.description,
		inLanguage: input.language,
		isPartOf: input.partOfSite ? ref(ids.website(input.origin)) : undefined,
		breadcrumb: input.hasBreadcrumb ? ref(ids.breadcrumb(input.url)) : undefined,
		mainEntity: input.mainEntity ? ref(input.mainEntity) : undefined,
		dateModified: input.dateModified,
	} as WebPage);
}

/** The breadcrumb trail, home first and this page last. */
export function breadcrumbNode(
	url: string,
	items: readonly { name: string; url: string }[],
): BreadcrumbList {
	return {
		"@type": "BreadcrumbList",
		"@id": ids.breadcrumb(url),
		itemListElement: items.map((item, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: item.name,
			item: item.url,
		})),
	};
}

/**
 * The links listed on a listing page or hub, in page order. `offset` keeps
 * positions continuous across the pages of a listing.
 */
export function itemListNode(input: {
	url: string;
	name: string;
	items: readonly { url: string; name?: string }[];
	offset?: number;
	/** Total number of items across every page. */
	total?: number;
}): ItemList {
	return compact({
		"@type": "ItemList",
		"@id": ids.list(input.url),
		name: input.name,
		numberOfItems: input.total ?? input.items.length,
		itemListOrder: "https://schema.org/ItemListOrderAscending",
		itemListElement: input.items.map((item, index) => ({
			"@type": "ListItem",
			position: (input.offset ?? 0) + index + 1,
			url: item.url,
			name: item.name,
		})),
	} as ItemList);
}

// ------------------------------------------------------------- practitioner

export type PracticePlaceInput = AddressInput & {
	siteId: number;
	practiceKind: string;
	name: string | null;
	coordinates: { lat: number; lon: number } | null;
	phone: string | null;
	/** Canonical URL of the establishment page, when the place has one. */
	establishmentUrl: string | null;
	/** Owner-provided opening hours only, never inferred. */
	openingHours?: readonly OpeningHoursInput[];
};

export type OpeningHoursInput = {
	/** schema.org day names: `Monday`…`Sunday`. */
	days: readonly string[];
	opens: string;
	closes: string;
	/** The first day the hours hold (`YYYY-MM-DD`), for hours of given dates (a duty). */
	validFrom?: string;
	/** The last day the hours hold (`YYYY-MM-DD`), included. */
	validThrough?: string;
};

export type PractitionerInput = {
	url: string;
	professionCode: string;
	/** The practitioner's identifier in its market's sources (an RPPS in France). */
	rpps: string;
	/** Identifier scheme of `rpps` (`RPPS`, `AT-WIEN`…); RPPS when absent. */
	idScheme?: string;
	/** Market of the practitioner (ISO 3166-1 alpha-2); France when absent. */
	country?: string;
	/** "Dr Marie Dubois". */
	name: string;
	givenName: string;
	familyName: string;
	honorificPrefix: string | null;
	/** Profession and specialty, in the page language ("Médecin généraliste"). */
	occupation: string;
	listingSlug: string | null;
	languages: readonly string[];
	/** Owner-provided photo only: a profession illustration does not depict the person. */
	photoUrl: string | null;
	/** Owner-provided website only. */
	website: string | null;
	places: readonly PracticePlaceInput[];
	/** Online booking is open: a `ReserveAction` on the page's booking panel. */
	bookingUrl: string | null;
};

const PLACE_TYPES = {
	office: "PhysiciansOffice",
	health_center: "MedicalClinic",
	hospital: "Hospital",
} as const;

/**
 * schema.org type of a place of practice. A private office is a `PhysiciansOffice` for a
 * doctor only (it is "a doctor's office"): a dentist's, midwife's or nurse's office is a
 * `MedicalBusiness`, the generic medical local business, and a French protected title's
 * (osteopath, psychotherapist, chiropractor, psychologist) a plain `LocalBusiness`.
 */
/** Profession codes of doctors: France's `10`, Austria's `ARZT`. */
const DOCTOR_PROFESSIONS = new Set(["10", "ARZT"]);

/**
 * schema.org types of the UK's practices and services (an optician is a `MedicalBusiness`, a
 * care home or a hospice a `MedicalOrganization`, a hospital a `Hospital`, an urgent care centre
 * a `MedicalClinic`), Czechia's facilities, Spain's centres, Italy's places and
 * Germany's facilities: the practice, facility, centre or place itself is the page's subject (those
 * markets list places of care, not people), and its branch surgeries are places of the same type.
 * A Czech facility or a Spanish centre is a `MedicalClinic` unless it is a dental practice, a
 * pharmacy or (in Spain) a hospital. An Italian hospital or accredited private clinic (both have
 * inpatient beds) is a `Hospital`, a pharmacy a `Pharmacy`, a parapharmacy (a shop allowed to sell
 * non-prescription medicines) a `MedicalBusiness`; a place of a regional list (#331) is a
 * `MedicalClinic` (an outpatient clinic, a lab, a consultorio, a mental health centre, an
 * addiction service, the guardia medica, a rehabilitation centre), except a nursing home or a
 * hospice (`MedicalOrganization`). A German hospital of any kind is a `Hospital`,
 * a rehabilitation clinic a `MedicalClinic`, a pharmacy a `Pharmacy`, a care home or hospice a
 * `MedicalOrganization` (#327). A Swiss hospital or clinic (general, psychiatric,
 * rehabilitation, specialised) is a `Hospital`, a birth centre a `MedicalClinic`, a pharmacy a
 * `Pharmacy`, a nursing home a `MedicalOrganization` (an organisation that provides care, not a
 * place to visit as a patient: no `geo`, which only a place has). A Polish establishment is a
 * `MedicalClinic`, except a hospital or sanatorium (`Hospital`), a dental clinic (`Dentist`), a
 * care home or hospice (`MedicalOrganization`) and nurses and midwives (`MedicalBusiness`). A
 * Finnish service location is a `MedicalClinic`, except a hospital (`Hospital`) and a dental clinic
 * (`Dentist`). A Lithuanian institution is a `MedicalClinic` unless it is a hospital (`Hospital`),
 * a dental clinic (`Dentist`), an optometrist's practice (`MedicalBusiness`) or a nursing service
 * (`MedicalOrganization`: its care is mostly given at the patient's home).
 * Ireland's the same way: a pharmacy is a `Pharmacy`, a hospital a `Hospital`, an HSE health
 * centre a `MedicalClinic`, a nursing home a `MedicalOrganization` (schema.org has no type of its
 * own for one). A Swedish pharmacy is a `Pharmacy`, a health centre a `MedicalClinic`; a Danish pharmacy and its
 * branch are each a `Pharmacy`, and so are an Icelandic pharmacy and its branch, an Icelandic
 * medical centre a `MedicalClinic`. A Croatian
 * institution of HZZO's lists is a `MedicalClinic` (a polyclinic, a specialist's practice, a health
 * centre, a laboratory), except a public health institute and the home physiotherapy and home
 * nursing providers, whose care is given at the patient's home (`MedicalOrganization`).
 */
type PracticeType =
	| "MedicalClinic"
	| "Dentist"
	| "Pharmacy"
	| "Hospital"
	| "MedicalBusiness"
	| "MedicalOrganization";

const PRACTICE_TYPES: Readonly<Record<string, PracticeType>> = {
	GB_GP: "MedicalClinic",
	GB_DENTAL: "Dentist",
	GB_PHARMACY: "Pharmacy",
	GB_OPTICIAN: "MedicalBusiness",
	GB_CARE_HOME: "MedicalOrganization",
	GB_HOSPITAL: "Hospital",
	GB_HOSPICE: "MedicalOrganization",
	GB_URGENT_CARE: "MedicalClinic",
	CZ_DENTIST: "Dentist",
	CZ_PHARMACY: "Pharmacy",
	ES_HOSPITAL: "Hospital",
	ES_DENTAL: "Dentist",
	ES_PHARMACY: "Pharmacy",
	ES_CARE_HOME: "MedicalOrganization",
	IT_PHARMACY: "Pharmacy",
	IT_PARAPHARMACY: "MedicalBusiness",
	IT_HOSPITAL: "Hospital",
	IT_CLINIC: "Hospital",
	IT_OUTPATIENT: "MedicalClinic",
	IT_LAB: "MedicalClinic",
	IT_NURSING_HOME: "MedicalOrganization",
	IT_FAMILY_COUNSELLING: "MedicalClinic",
	IT_MENTAL_HEALTH: "MedicalClinic",
	IT_ADDICTION: "MedicalClinic",
	IT_OUT_OF_HOURS: "MedicalClinic",
	IT_REHABILITATION: "MedicalClinic",
	IT_HOSPICE: "MedicalOrganization",
	DE_HOSPITAL: "Hospital",
	DE_PSYCHIATRIC_HOSPITAL: "Hospital",
	DE_CHILDRENS_HOSPITAL: "Hospital",
	DE_REHAB_CLINIC: "MedicalClinic",
	DE_PHARMACY: "Pharmacy",
	DE_CARE_HOME: "MedicalOrganization",
	DE_HOSPICE: "MedicalOrganization",
	// The practices OpenStreetMap maps (#376): a practice, never a person, even under a person's name.
	DE_GP_PRACTICE: "MedicalClinic",
	DE_DENTAL_PRACTICE: "Dentist",
	DE_PAEDIATRIC_PRACTICE: "MedicalClinic",
	DE_GYNAECOLOGY_PRACTICE: "MedicalClinic",
	DE_EYE_PRACTICE: "MedicalClinic",
	DE_ENT_PRACTICE: "MedicalClinic",
	DE_DERMATOLOGY_PRACTICE: "MedicalClinic",
	DE_ORTHOPAEDIC_PRACTICE: "MedicalClinic",
	DE_INTERNAL_MEDICINE_PRACTICE: "MedicalClinic",
	DE_UROLOGY_PRACTICE: "MedicalClinic",
	DE_PSYCHOTHERAPY_PRACTICE: "MedicalClinic",
	DE_PHYSIOTHERAPY_PRACTICE: "MedicalClinic",
	DE_MEDICAL_PRACTICE: "MedicalClinic",
	CH_HOSPITAL: "Hospital",
	CH_PSYCHIATRIC_CLINIC: "Hospital",
	CH_REHAB_CLINIC: "Hospital",
	CH_SPECIALTY_CLINIC: "Hospital",
	CH_BIRTH_CENTRE: "MedicalClinic",
	CH_PHARMACY: "Pharmacy",
	CH_NURSING_HOME: "MedicalOrganization",
	EE_HOSPITAL: "Hospital",
	EE_FAMILY_PRACTICE: "MedicalClinic",
	EE_DENTAL: "Dentist",
	EE_SPECIALIST: "MedicalClinic",
	EE_NURSING: "MedicalOrganization",
	EE_MIDWIFERY: "MedicalClinic",
	EE_PHYSIOTHERAPY: "MedicalClinic",
	EE_PSYCHOLOGY: "MedicalClinic",
	EE_SPEECH_THERAPY: "MedicalClinic",
	EE_PHARMACY: "Pharmacy",
	PL_HOSPITAL: "Hospital",
	PL_SPA: "Hospital",
	PL_DENTAL: "Dentist",
	PL_LONG_TERM_CARE: "MedicalOrganization",
	PL_HOSPICE: "MedicalOrganization",
	PL_NURSING: "MedicalBusiness",
	NO_HOSPITAL: "Hospital",
	NO_MENTAL_HEALTH: "Hospital",
	NO_GP: "MedicalClinic",
	NO_EMERGENCY: "MedicalClinic",
	NO_SPECIALIST: "MedicalClinic",
	NO_DENTAL: "Dentist",
	NO_NURSING_HOME: "MedicalOrganization",
	NO_PHARMACY: "Pharmacy",
	IE_PHARMACY: "Pharmacy",
	IE_HOSPITAL: "Hospital",
	IE_HEALTH_CENTRE: "MedicalClinic",
	IE_NURSING_HOME: "MedicalOrganization",
	FI_HOSPITAL: "Hospital",
	FI_DENTAL: "Dentist",
	LT_HOSPITAL: "Hospital",
	LT_DENTAL: "Dentist",
	LT_OPTOMETRY: "MedicalBusiness",
	LT_NURSING: "MedicalOrganization",
	CY_HOSPITAL: "Hospital",
	CY_HEALTH_CENTRE: "MedicalClinic",
	CY_PHARMACY: "Pharmacy",
	LV_GP_PRACTICE: "MedicalClinic",
	LV_HOSPITAL: "Hospital",
	LV_PHARMACY: "Pharmacy",
	SE_PHARMACY: "Pharmacy",
	SE_HEALTH_CENTRE: "MedicalClinic",
	MT_PHARMACY: "Pharmacy",
	MT_HEALTH_CENTRE: "MedicalClinic",
	NL_PHARMACY: "Pharmacy",
	NL_HOSPITAL: "Hospital",
	NL_OUTPATIENT_CLINIC: "MedicalClinic",
	NL_OUT_OF_HOURS_POST: "MedicalClinic",
	BE_HOSPITAL: "Hospital",
	BE_PSYCHIATRIC_HOSPITAL: "Hospital",
	BE_CARE_HOME: "MedicalOrganization",
	BE_PSYCHIATRIC_CARE_HOME: "MedicalOrganization",
	BE_MENTAL_HEALTH_CENTRE: "MedicalClinic",
	BE_HOME_NURSING: "MedicalOrganization",
	BE_COMMUNITY_HEALTH_CENTRE: "MedicalClinic",
	SK_HOSPITAL: "Hospital",
	SK_POLYCLINIC: "MedicalClinic",
	SK_DENTIST: "Dentist",
	SK_ORTHODONTICS: "Dentist",
	SK_DENTAL_HYGIENE: "Dentist",
	SK_DENTAL_EMERGENCY: "Dentist",
	SK_PHARMACY: "Pharmacy",
	SK_PHARMACY_BRANCH: "Pharmacy",
	SK_HOSPITAL_PHARMACY: "Pharmacy",
	SK_MEDICAL_SUPPLIES: "MedicalBusiness",
	SK_HOME_NURSING: "MedicalOrganization",
	SK_NURSING_HOUSE: "MedicalOrganization",
	SK_HOSPICE: "MedicalOrganization",
	SK_SPA: "MedicalOrganization",
	HR_POLYCLINIC: "MedicalClinic",
	HR_SPECIALIST_PRACTICE: "MedicalClinic",
	HR_HEALTH_CENTRE: "MedicalClinic",
	HR_PUBLIC_HEALTH_INSTITUTE: "MedicalOrganization",
	HR_HOME_PHYSIOTHERAPY: "MedicalOrganization",
	HR_HOME_NURSING: "MedicalOrganization",
	HR_LABORATORY: "MedicalClinic",
	HR_PHARMACY: "Pharmacy",
	HR_PHARMACY_DEPOT: "Pharmacy",
	HR_HOSPITAL: "Hospital",
	DK_PHARMACY: "Pharmacy",
	DK_PHARMACY_BRANCH: "Pharmacy",
	IS_PHARMACY: "Pharmacy",
	IS_PHARMACY_BRANCH: "Pharmacy",
	IS_MEDICAL_CENTRE: "MedicalClinic",
	IS_HEALTH_CENTRE: "MedicalClinic",
};

/** The schema.org type of a market of practices' page subject (`PRACTICE_TYPES`), if any. */
function practiceTypeOf(professionCode: string): PracticeType | null {
	return (
		PRACTICE_TYPES[professionCode] ??
		(professionCode.startsWith("CZ_") ||
		professionCode.startsWith("ES_") ||
		professionCode.startsWith("PL_") ||
		professionCode.startsWith("FI_") ||
		professionCode.startsWith("LT_") ||
		professionCode.startsWith("SK_")
			? "MedicalClinic"
			: null)
	);
}

function placeTypeOf(practiceKind: string, professionCode: string) {
	const practice = practiceTypeOf(professionCode);
	if (practice) return practice;
	// A French protected title (an osteopath's, a psychologist's practice) is no medical business:
	// the generic local business.
	if (practiceKind === "office" && isProtectedTitle(professionCode)) return "LocalBusiness";
	if (practiceKind === "office" && !DOCTOR_PROFESSIONS.has(professionCode))
		return "MedicalBusiness";
	return PLACE_TYPES[practiceKind as keyof typeof PLACE_TYPES] ?? "MedicalClinic";
}

function openingHoursOf(
	hours: readonly OpeningHoursInput[] | undefined,
): OpeningHoursSpecification[] {
	return (hours ?? []).map((item) => ({
		"@type": "OpeningHoursSpecification",
		dayOfWeek: item.days.map((day) => `https://schema.org/${day}`) as never,
		opens: item.opens,
		closes: item.closes,
		validFrom: item.validFrom,
		validThrough: item.validThrough,
	}));
}

/**
 * A place of practice. An establishment (hospital, health center with a FINESS
 * page) is identified by its own page's `@id`, so both pages describe the same
 * entity; a private office by a fragment of the practitioner's page.
 */
function placeNode(practitionerUrl: string, professionCode: string, place: PracticePlaceInput) {
	const type = placeTypeOf(place.practiceKind, professionCode);
	const node = {
		"@type": type,
		"@id": place.establishmentUrl
			? ids.establishment(place.establishmentUrl)
			: ids.site(practitionerUrl, place.siteId),
		name: place.name ?? undefined,
		url: place.establishmentUrl ?? undefined,
		address: postalAddress(place),
		geo: place.coordinates ? geoCoordinates(place.coordinates) : undefined,
		telephone: e164(place.phone),
		openingHoursSpecification: openingHoursOf(place.openingHours),
	};
	return node as
		| PhysiciansOffice
		| MedicalBusiness
		| LocalBusiness
		| MedicalClinic
		| Hospital
		| Dentist
		| Pharmacy;
}

function reserveAction(bookingUrl: string): ReserveAction {
	return {
		"@type": "ReserveAction",
		target: {
			"@type": "EntryPoint",
			urlTemplate: bookingUrl,
			actionPlatform: [
				"https://schema.org/DesktopWebPlatform",
				"https://schema.org/MobileWebPlatform",
			],
		},
	} as ReserveAction;
}

/**
 * The `@id` of a practitioner page's subject: `#establishment` for an organisation (a practice,
 * a facility: `practiceTypeOf`), `#practitioner` for a person.
 */
export function practitionerSubjectId(url: string, professionCode: string): string {
	return practiceTypeOf(professionCode) ? ids.establishment(url) : ids.practitioner(url);
}

/**
 * The practitioner and their places of practice. Doctors are
 * `IndividualPhysician` with `practicesAt`; dentists `Dentist` (a local
 * business: address, geo and phone sit on it, the other places are
 * `location`s); midwives `Person` with `hasOccupation` and `workLocation`.
 * Every one carries the RPPS as a `PropertyValue`. A UK practice is itself the
 * organisation (`MedicalClinic`, `Dentist`, `Pharmacy`), its ODS or list code its
 * identifier, its branch surgeries further `location`s.
 */
export function practitionerNodes(input: PractitionerInput): Thing[] {
	const primary = input.places[0];
	const places = input.places.map((place) =>
		placeNode(input.url, input.professionCode, {
			...place,
			country: place.country ?? input.country,
		}),
	);
	const placeRefs = places.map((place) => ref((place as { "@id": string })["@id"]));
	// A key Apercura derives (a Croatian pharmacy's or hospital's, a Northern Irish dental
	// surgery's) is nobody's identifier: none.
	const identifier: PropertyValue | undefined =
		isHrDerivedScheme(input.idScheme) || input.idScheme === "GB-BSO-DENT"
			? undefined
			: { "@type": "PropertyValue", propertyID: input.idScheme ?? "RPPS", value: input.rpps };
	const common = {
		"@id": practitionerSubjectId(input.url, input.professionCode),
		url: input.url,
		name: input.name,
		image: input.photoUrl ?? undefined,
		identifier,
		knowsLanguage: [...input.languages],
		sameAs: input.website ?? undefined,
		mainEntityOfPage: ref(ids.webPage(input.url)),
		potentialAction: input.bookingUrl ? reserveAction(input.bookingUrl) : undefined,
	};
	const localBusiness = {
		address: primary
			? postalAddress({ ...primary, country: primary.country ?? input.country })
			: undefined,
		geo: primary?.coordinates ? geoCoordinates(primary.coordinates) : undefined,
		telephone: e164(primary?.phone),
	};
	const specialty = one(medicalSpecialtiesOf(input.listingSlug));

	let person: Thing;
	const practiceType = practiceTypeOf(input.professionCode);
	// A UK practice: an organisation (a local business), its own address first, its branch
	// surgeries as further `location`s.
	if (practiceType) {
		const practice = {
			"@type": practiceType,
			...common,
			...localBusiness,
			// An organisation that is not a place (a Swiss or Irish nursing home) has no coordinates.
			geo: practiceType === "MedicalOrganization" ? undefined : localBusiness.geo,
			// Nor has it opening hours, which schema.org gives to places and local businesses.
			openingHoursSpecification:
				practiceType === "MedicalOrganization" ? undefined : openingHoursOf(primary?.openingHours),
			// schema.org gives `medicalSpecialty` to medical organisations and clinics, not to the
			// generic `MedicalBusiness` (a local business only): nurses, parapharmacies, optometrists.
			medicalSpecialty: practiceType === "MedicalBusiness" ? undefined : specialty,
			location: one(placeRefs.slice(1)),
		};
		return [
			practice as
				| MedicalClinic
				| Dentist
				| Pharmacy
				| Hospital
				| MedicalBusiness
				| MedicalOrganization,
			...places.slice(1),
		].map(compact);
	}
	// Physicians: French profession 10, Austrian ARZT, Slovenia's family, children's and school
	// doctors and gynaecologists, Croatia's family doctors, paediatricians and gynaecologists.
	// Dentists: 40, ZAHNARZT, SI_DENTIST, HR_DENTIST.
	if (
		input.professionCode === "10" ||
		input.professionCode === "ARZT" ||
		input.professionCode === SI_FAMILY_DOCTOR ||
		input.professionCode === SI_CHILDREN_DOCTOR ||
		input.professionCode === SI_GYNAECOLOGIST ||
		input.professionCode === HR_FAMILY_DOCTOR ||
		input.professionCode === HR_PAEDIATRICIAN ||
		input.professionCode === HR_GYNAECOLOGIST
	) {
		person = {
			"@type": "IndividualPhysician",
			...common,
			...localBusiness,
			medicalSpecialty: specialty,
			practicesAt: one(placeRefs),
		} as IndividualPhysician;
	} else if (
		input.professionCode === "40" ||
		input.professionCode === "ZAHNARZT" ||
		input.professionCode === SI_DENTIST ||
		input.professionCode === HR_DENTIST
	) {
		person = {
			"@type": "Dentist",
			...common,
			...localBusiness,
			medicalSpecialty: specialty,
			location: one(placeRefs),
		} as Dentist;
	} else {
		person = {
			"@type": "Person",
			...common,
			givenName: input.givenName,
			familyName: input.familyName,
			honorificPrefix: input.honorificPrefix ?? undefined,
			jobTitle: input.occupation,
			hasOccupation: {
				"@type": "Occupation",
				name: input.occupation,
				// ISCO-08 2222: midwifery professionals; 2221: nursing professionals; the paramedical
				// professions and the protected titles (`ISCO_CATEGORIES`).
				occupationalCategory: iscoCategory(input.professionCode),
			},
			address: localBusiness.address,
			telephone: localBusiness.telephone,
			workLocation: one(placeRefs),
		} as Person;
	}
	return [person, ...places].map(compact);
}

// ------------------------------------------------------------ establishment

export type EstablishmentInput = AddressInput & {
	url: string;
	kind: string;
	/**
	 * The schema.org type of the establishment's kind (`Pharmacy`, `DiagnosticLab`, `MedicalOrganization`,
	 * #323), when FINESS+ gives one of the kinds listed; else the place's kind decides.
	 */
	schemaType?: FrEstablishmentSchemaType | null;
	name: string;
	finess: string;
	coordinates: { lat: number; lon: number } | null;
	phone: string | null;
	/** The hours and closures the structure that manages the page states, if any. */
	openingHours?: readonly OpeningHoursInput[];
};

const ESTABLISHMENT_TYPES = { hospital: "Hospital", health_center: "MedicalClinic" } as const;

/** A pharmacy, a hospital, a health centre, a laboratory or a nursing home, with its FINESS number. */
export function establishmentNode(input: EstablishmentInput): Thing {
	return compact({
		"@type":
			input.schemaType ??
			ESTABLISHMENT_TYPES[input.kind as keyof typeof ESTABLISHMENT_TYPES] ??
			"MedicalClinic",
		"@id": ids.establishment(input.url),
		url: input.url,
		name: input.name,
		identifier: { "@type": "PropertyValue", propertyID: "FINESS", value: input.finess },
		address: postalAddress(input),
		geo: input.coordinates ? geoCoordinates(input.coordinates) : undefined,
		telephone: e164(input.phone),
		openingHoursSpecification: openingHoursOf(input.openingHours),
		mainEntityOfPage: ref(ids.webPage(input.url)),
	} as Hospital | MedicalClinic | MedicalOrganization | Pharmacy | DiagnosticLab);
}

// ------------------------------------------------------------ pharmacies on duty

export type DutyPharmacyInput = AddressInput & {
	/**
	 * `@id`: the pharmacy's own page's subject when the rota names its page (`practitionerSubjectId`,
	 * the same entity as on that page), else a fragment of the page of pharmacies on duty.
	 */
	id: string;
	name: string;
	/** The pharmacy's page, when it has one. */
	url: string | null;
	phone: string | null;
	/** Its duties, each on its date (`validFrom` = `validThrough`). */
	hours: readonly OpeningHoursInput[];
};

/**
 * The pharmacies on duty of a page as an `ItemList` of `Pharmacy` nodes, each with its duties as
 * dated `OpeningHoursSpecification`s (`validFrom`, `validThrough`): opening hours Apercura prints
 * only from a source that states them. A rota names the pharmacy on duty and the day; the hours
 * are the rota's own or, where it gives none (Cyprus), the law's that it applies (the decree on
 * pharmacies' opening hours, `CY_DUTY_HOURS`, Sunday's on the holidays of the Pharmacy
 * Council's notice, `CY_DUTY_HOLIDAYS`). A duty past midnight closes before it opens, on
 * the next day, as schema.org reads it.
 */
export function dutyListNode(input: {
	url: string;
	name: string;
	pharmacies: readonly DutyPharmacyInput[];
}): ItemList {
	return compact({
		"@type": "ItemList",
		"@id": ids.list(input.url),
		name: input.name,
		numberOfItems: input.pharmacies.length,
		itemListOrder: "https://schema.org/ItemListOrderAscending",
		itemListElement: input.pharmacies.map((pharmacy, index) => ({
			"@type": "ListItem",
			position: index + 1,
			item: {
				"@type": "Pharmacy",
				"@id": pharmacy.id,
				name: pharmacy.name,
				url: pharmacy.url ?? undefined,
				address: postalAddress(pharmacy),
				telephone: e164(pharmacy.phone),
				openingHoursSpecification: openingHoursOf(pharmacy.hours),
			},
		})),
	} as ItemList);
}

/** Keys that must never appear in Apercura's structured data (deontology, R.4127-19-1). */
export const FORBIDDEN_KEYS = ["aggregateRating", "review", "reviews", "ratingValue"] as const;

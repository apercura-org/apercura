/**
 * Lithuanian taxonomy: the kinds of licensed health-care institution the State Accreditation
 * Service for Health Care Activities (VASPVT) lists (docs/adr/0002-multi-country.md,
 * "Lithuania"), each its own Lithuanian listing.
 *
 * A Lithuanian page is an activity address of a licensed institution: a hospital, a primary
 * care centre, a clinic, a dental clinic, a nursing service. VASPVT names no kind of
 * institution: the kind is read from the services licensed at the address (`IstaigosPaslauga`,
 * with the mode, group and level of each service in `PaslauguNustatymas`), the most specific
 * first (`ltKindOfServices`). Every licensed service is shown on the page; none is a listing of
 * its own. No individual health worker is listed.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by
 * listing slug, like the other markets'. Listing slugs are Lithuanian, without diacritics, and
 * never collide with another market's (tested), so a listing slug always names one market.
 */

/** Hospitals: an address licensed for inpatient services (stacionarinės paslaugos). */
export const LT_HOSPITAL = "LT_HOSPITAL";
/** Primary care: an address licensed for family medicine (šeimos medicina). */
export const LT_PRIMARY_CARE = "LT_PRIMARY_CARE";
/** Outpatient specialist care: medical centres and clinics (ambulatorinės specializuotos). */
export const LT_SPECIALIST = "LT_SPECIALIST";
/** Dental and oral care (odontologinės ir burnos priežiūros paslaugos). */
export const LT_DENTAL = "LT_DENTAL";
/** Mental health centres and practices (psichikos sveikatos priežiūra, medicinos psichologija). */
export const LT_MENTAL_HEALTH = "LT_MENTAL_HEALTH";
/** Rehabilitation, physiotherapy, occupational therapy and therapeutic massage. */
export const LT_REHABILITATION = "LT_REHABILITATION";
/** Nursing, home nursing and midwifery practices (slaugos ir akušerio praktika). */
export const LT_NURSING = "LT_NURSING";
/** Medical laboratories (laboratorinė diagnostika). */
export const LT_LABORATORY = "LT_LABORATORY";
/** Optometrists' practices (optometrininko praktika). */
export const LT_OPTOMETRY = "LT_OPTOMETRY";

/** Profession codes of the Lithuanian pages (kinds of institution) and their URL slugs. */
export const LT_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[LT_HOSPITAL]: { slug: "ligonines", enabled: true },
	[LT_PRIMARY_CARE]: { slug: "seimos-medicina", enabled: true },
	[LT_SPECIALIST]: { slug: "medicinos-centrai", enabled: true },
	[LT_DENTAL]: { slug: "odontologijos-klinikos", enabled: true },
	[LT_MENTAL_HEALTH]: { slug: "psichikos-sveikatos-centrai", enabled: true },
	[LT_REHABILITATION]: { slug: "reabilitacija", enabled: true },
	[LT_NURSING]: { slug: "slauga", enabled: true },
	[LT_LABORATORY]: { slug: "laboratorijos", enabled: true },
	[LT_OPTOMETRY]: { slug: "optometrijos-kabinetai", enabled: true },
};

export const LT_DEFAULT_PROFESSIONS = Object.keys(LT_PROFESSIONS);

/**
 * One licensed service of an address, as `PaslauguNustatymas` sets it: its mode (`paslaugos_budas`:
 * `1` outpatient, `2` inpatient, `3` a professional practice, `0` other, public health among
 * them), group (`paslaugos_grupes_id`: `1` medical, `2` dental, `3` oral care, `5` nursing),
 * level (`paslaugos_lygio_id`: `0` none, `1` primary, `2` secondary, `3` tertiary), type
 * (`paslaugos_tipo_id`, `4` for nursing practices) and name (`Paslauga.pavadinimas`).
 */
export type LtService = {
	mode: string;
	group: string;
	level: string;
	type: string;
	name: string;
};

const lower = (text: string) => text.toLocaleLowerCase("lt");

/** Services that name a laboratory, a pathology laboratory or a tissue bank's laboratory work. */
const isLaboratory = (name: string) => /^laboratorin|^patologija \(/.test(lower(name));

/** Services of the mental health field. */
const isMentalHealth = (name: string) =>
	/psichi|psichoterap|medicinos psichologo/.test(lower(name));

/** Services of rehabilitation, physiotherapy, occupational therapy and massage. */
const isRehabilitation = (name: string) =>
	/reabilitac|kineziterap|ergoterap|masažas|logopedij/.test(lower(name));

/** Services of nursing and midwifery practices. */
const isNursing = (name: string) => /slaug|akušerio praktika|paliatyv/.test(lower(name));

/**
 * Public health services (mode `0`, no group and no type): compulsory hygiene, first-aid and
 * addiction training, pest control, health impact assessment. A municipality's public health
 * bureau gives them; no patient visits for care, and their names ("…psichiką veikiančių
 * medžiagų…") must not read as mental health care.
 */
const isPublicHealth = (service: LtService) =>
	service.mode === "0" && service.group === "" && service.type === "";

/**
 * Resuscitation and intensive care (`Reanimacija ir intensyvioji terapija I-I`, `Bendroji
 * intensyvioji priežiūra`): its first level is licensed wherever patients are sedated or
 * operated on (polyclinics, day surgery and dental clinics), so on its own it makes no hospital.
 */
const isIntensiveCare = (name: string) => /reanimacij|intensyvi/.test(lower(name));

/** Inpatient supportive treatment, nursing and palliative care: a nursing hospital's beds. */
const isInpatientNursing = (name: string) =>
	/palaikom(?:asis|ojo) gydym|slaug|paliatyv/.test(lower(name));

/**
 * Dental and oral care: the dental and oral care groups (`2`, `3`), and the dental services the
 * register files with the medical ones (`Ortopedinė odontologija`, prosthodontics) or names so
 * (`Dantų techniko praktika`).
 */
const isDental = (service: LtService) =>
	service.group === "2" || service.group === "3" || /odontolog|dantų/.test(lower(service.name));

/**
 * The medical services a dental clinic holds next to its dental care: anaesthesia (sedation)
 * and maxillofacial surgery. Beside dental care they make no medical centre.
 */
const isDentalCompanion = (name: string) => /anesteziolog|reanimatolog|žandikaul/.test(lower(name));

/**
 * The kind of a Lithuanian activity address from the services licensed there, once its public
 * health services are set aside (`isPublicHealth`), the most specific first:
 *
 * 1. acute or specialised inpatient services make a hospital; resuscitation and intensive care
 *    alone do not (polyclinics and day surgery clinics hold it), nor nursing beds (3.);
 * 2. family medicine makes a primary care centre (one with nursing beds included);
 * 3. inpatient nursing, supportive treatment or palliative care makes nursing care (a nursing
 *    hospital, as Estonia lists its nursing hospitals);
 * 4. dental care makes a dental clinic when its only other medical services at the secondary or
 *    tertiary level are those a dental clinic holds (`isDentalCompanion`); other outpatient
 *    medical services at those levels make a medical centre;
 * 5. then mental health, other medical services (imaging, day surgery, dietetics, an address
 *    with intensive care only), laboratories, nursing and midwifery, rehabilitation and
 *    optometry.
 *
 * Null for an address that patients do not visit for care: public health services alone
 * (hygiene training, pest control), an ambulance service, a pharmacist's extended practice
 * (pharmacies are licensed by another authority, whose list is not open), a tissue bank or a
 * biobank.
 */
export function ltKindOfServices(licensed: readonly LtService[]): string | null {
	const services = licensed.filter((service) => !isPublicHealth(service));
	if (services.length === 0) return null;
	const names = services.map((service) => service.name);
	const inpatient = services.filter((service) => service.mode === "2");
	if (
		inpatient.some((service) => !isIntensiveCare(service.name) && !isInpatientNursing(service.name))
	) {
		return LT_HOSPITAL;
	}
	if (names.some((name) => lower(name) === "šeimos medicina")) return LT_PRIMARY_CARE;
	if (inpatient.some((service) => isInpatientNursing(service.name))) return LT_NURSING;
	const dental = services.some(isDental);
	const secondary = services.filter(
		(service) =>
			service.mode === "1" &&
			service.group === "1" &&
			(service.level === "2" || service.level === "3") &&
			!isDental(service),
	);
	if (dental && secondary.every((service) => isDentalCompanion(service.name))) return LT_DENTAL;
	if (secondary.length > 0) return LT_SPECIALIST;
	if (names.some(isMentalHealth)) return LT_MENTAL_HEALTH;
	if (services.some((service) => service.group === "1") || inpatient.length > 0) {
		return LT_SPECIALIST;
	}
	if (names.some(isLaboratory)) return LT_LABORATORY;
	if (
		services.some((service) => service.mode === "3" && service.type === "4") ||
		names.some(isNursing)
	) {
		return LT_NURSING;
	}
	if (names.some(isRehabilitation)) return LT_REHABILITATION;
	if (names.some((name) => lower(name).startsWith("optometrinink"))) return LT_OPTOMETRY;
	if (
		names.some((name) => /^dienos (chirurgija|stacionaras)|^dietist|^anestezija/.test(lower(name)))
	) {
		return LT_SPECIALIST;
	}
	return null;
}

/** Listing slug of a Lithuanian page: its kind's (`odontologijos-klinikos`). */
export function ltListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return LT_PROFESSIONS[professionCode]?.slug ?? null;
}

const LT_LISTING_SLUGS: ReadonlySet<string> = new Set(
	Object.values(LT_PROFESSIONS).map((profession) => profession.slug),
);

/** Every Lithuanian listing slug. */
export function allLtListingSlugs(): Set<string> {
	return new Set(LT_LISTING_SLUGS);
}

/**
 * First URL segments of the Lithuanian pages that can never be a listing slug: the Lithuanian
 * route segments of the market (`/lt/istaiga/…`, `/lt/katalogas`) and the technical ones.
 */
export const LT_RESERVED_SEGMENTS = [
	"istaiga",
	"organizacija",
	"katalogas",
	"paieska",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"apie",
	"open-source",
	"duomenys",
	"prieinamumas",
	"privatumas",
	"teisine-informacija",
	"naudojimo-salygos",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"jusu-svetainei",
	"open-data",
] as const;

/** True when `slug` can be served as a Lithuanian listing page. */
export function isLtListingSlug(slug: string): boolean {
	return !(LT_RESERVED_SEGMENTS as readonly string[]).includes(slug) && LT_LISTING_SLUGS.has(slug);
}

/** The profession code of a Lithuanian listing slug (`ligonines` → `LT_HOSPITAL`). */
export function ltProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(LT_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

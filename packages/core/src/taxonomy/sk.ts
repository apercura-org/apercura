/**
 * Slovak taxonomy: the kinds of health facility (druh zdravotníckeho zariadenia) and of pharmacy
 * (typ lekárne) of the self-governing regions' eVÚC registers, mapped to Slovak listing slugs
 * (docs/adr/0002-multi-country.md, "Slovakia").
 *
 * Slovakia has no national open list of its health facilities: each of its eight self-governing
 * regions (samosprávne kraje) licenses health facilities and pharmacies and keeps its register in
 * the shared eVÚC system, and two of them publish theirs under an open licence: the Banská
 * Bystrica region (BBSK, CC BY, refreshed every night) and the Trnava region (TTSK, CC BY 4.0, an
 * older extract). The market lists what those two publish, never more.
 *
 * A Slovak page is a facility, never a person: an outpatient practice (ambulancia), a shared
 * diagnostic unit, a one-day surgery, a hospital, a home nursing agency, a pharmacy. Many of
 * them are named after the doctor who runs them ("Všeobecná ambulancia pre dospelých, MUDr. …,
 * Zvolen, (… s.r.o.)"): the page keeps the name as the register gives it, and says what the
 * facility is by its kind (`SK_KIND_SLUGS`, "Všeobecná ambulancia pre dospelých"), the way
 * Czechia's facility pages do. The professional representative (odborný zástupca) the registers
 * name is never read.
 *
 * Labels are not stored here: they live in the i18n catalogs under `taxonomy.*`, keyed by slug:
 * the listing's in the plural (`taxonomy.listing.*`), each kind's in the singular
 * (`taxonomy.profession.*`, the register's own word for one facility). Listing slugs are Slovak,
 * without diacritics, and never collide with another market's (tested).
 */

/** General practices for adults (všeobecná ambulancia pre dospelých). */
export const SK_GP = "SK_GP";
/** General practices for children and adolescents (všeobecná ambulancia pre deti a dorast). */
export const SK_PAEDIATRIC_GP = "SK_PAEDIATRIC_GP";
/** Gynaecology and obstetrics practices, primary or specialist (gynekologicko-pôrodnícka ambulancia). */
export const SK_GYNAECOLOGY = "SK_GYNAECOLOGY";
/** Dental practices (ambulancia zubného lekárstva). */
export const SK_DENTIST = "SK_DENTIST";
/** Orthodontic practices (ambulancia čeľustnej ortopédie). */
export const SK_ORTHODONTICS = "SK_ORTHODONTICS";
/** Dental hygiene practices (ambulancia dentálnej hygieny). */
export const SK_DENTAL_HYGIENE = "SK_DENTAL_HYGIENE";
/** Internal medicine practices (ambulancia vnútorného lekárstva). */
export const SK_INTERNAL_MEDICINE = "SK_INTERNAL_MEDICINE";
/** Ophthalmology practices (oftalmologická ambulancia). */
export const SK_OPHTHALMOLOGY = "SK_OPHTHALMOLOGY";
/** Surgery practices (chirurgická ambulancia). */
export const SK_SURGERY = "SK_SURGERY";
/** Physical medicine, balneology and rehabilitation practices (ambulancia FBLR). */
export const SK_REHABILITATION = "SK_REHABILITATION";
/** Neurology practices (neurologická ambulancia). */
export const SK_NEUROLOGY = "SK_NEUROLOGY";
/** Psychiatry practices, adults' and children's (psychiatrická ambulancia). */
export const SK_PSYCHIATRY = "SK_PSYCHIATRY";
/** Clinical psychology practices (ambulancia klinickej psychológie). */
export const SK_PSYCHOLOGY = "SK_PSYCHOLOGY";
/** Orthopaedics practices (ortopedická ambulancia). */
export const SK_ORTHOPAEDICS = "SK_ORTHOPAEDICS";
/** Dermatovenereology practices (dermatovenerologická ambulancia). */
export const SK_DERMATOLOGY = "SK_DERMATOLOGY";
/** Cardiology practices (kardiologická ambulancia). */
export const SK_CARDIOLOGY = "SK_CARDIOLOGY";
/** Ear, nose and throat practices (otorinolaryngologická ambulancia). */
export const SK_ENT = "SK_ENT";
/** Every other specialist practice (diabetology, urology, allergology, oncology…). */
export const SK_SPECIALIST = "SK_SPECIALIST";
/** Out-of-hours services (ambulancia pevnej ambulantnej pohotovostnej služby), adults' and children's. */
export const SK_EMERGENCY = "SK_EMERGENCY";
/** Dental out-of-hours services (ambulancia zubno-lekárskej pohotovostnej služby). */
export const SK_DENTAL_EMERGENCY = "SK_DENTAL_EMERGENCY";
/** Shared diagnostic and therapeutic units: laboratories, imaging, dialysis (SVaLZ). */
export const SK_DIAGNOSTICS = "SK_DIAGNOSTICS";
/** One-day care facilities (zariadenie na poskytovanie jednodňovej zdravotnej starostlivosti). */
export const SK_ONE_DAY_CARE = "SK_ONE_DAY_CARE";
/** Day-care centres (stacionár). */
export const SK_DAY_CENTRE = "SK_DAY_CENTRE";
/** Hospitals: general and specialised hospitals, and long-term care hospitals (liečebňa). */
export const SK_HOSPITAL = "SK_HOSPITAL";
/** Polyclinics (poliklinika). */
export const SK_POLYCLINIC = "SK_POLYCLINIC";
/** Home nursing agencies (agentúra domácej ošetrovateľskej starostlivosti, ADOS). */
export const SK_HOME_NURSING = "SK_HOME_NURSING";
/** Nursing houses (dom ošetrovateľskej starostlivosti). */
export const SK_NURSING_HOUSE = "SK_NURSING_HOUSE";
/** Hospices, residential and mobile (hospic, mobilný hospic). */
export const SK_HOSPICE = "SK_HOSPICE";
/** Spas: natural healing spas and spa hospitals (prírodné liečebné kúpele, kúpeľná liečebňa). */
export const SK_SPA = "SK_SPA";
/** Public pharmacies (verejná lekáreň). */
export const SK_PHARMACY = "SK_PHARMACY";
/** Branches of a public pharmacy (pobočka verejnej lekárne). */
export const SK_PHARMACY_BRANCH = "SK_PHARMACY_BRANCH";
/** Hospital pharmacies that dispense to the public (nemocničná lekáreň s výdajom verejnosti). */
export const SK_HOSPITAL_PHARMACY = "SK_HOSPITAL_PHARMACY";
/** Medical device outlets: general, orthopaedic-prosthetic, hearing aids (výdajňa zdravotníckych pomôcok). */
export const SK_MEDICAL_SUPPLIES = "SK_MEDICAL_SUPPLIES";

/** The listing of the dental practices: general dentistry, orthodontics and dental hygiene. */
const SK_DENTAL_LISTING = "zubne-ambulancie";
/** The listing of the out-of-hours services, medical and dental. */
const SK_EMERGENCY_LISTING = "pohotovostne-sluzby";
/** The listing of nursing houses and hospices. */
const SK_NURSING_LISTING = "osetrovatelske-domy-a-hospice";
/** The listing of pharmacies, their branches and hospital pharmacies open to the public. */
const SK_PHARMACY_LISTING = "lekarne";

/** Profession codes of the Slovak facilities (kinds) and their listing's URL slug. */
export const SK_PROFESSIONS: Readonly<Record<string, { slug: string; enabled: boolean }>> = {
	[SK_GP]: { slug: "vseobecni-lekari-pre-dospelych", enabled: true },
	[SK_PAEDIATRIC_GP]: { slug: "vseobecni-lekari-pre-deti-a-dorast", enabled: true },
	[SK_GYNAECOLOGY]: { slug: "gynekologicke-ambulancie", enabled: true },
	[SK_DENTIST]: { slug: SK_DENTAL_LISTING, enabled: true },
	[SK_ORTHODONTICS]: { slug: SK_DENTAL_LISTING, enabled: true },
	[SK_DENTAL_HYGIENE]: { slug: SK_DENTAL_LISTING, enabled: true },
	[SK_INTERNAL_MEDICINE]: { slug: "interne-ambulancie", enabled: true },
	[SK_OPHTHALMOLOGY]: { slug: "ocne-ambulancie", enabled: true },
	[SK_SURGERY]: { slug: "chirurgicke-ambulancie", enabled: true },
	[SK_REHABILITATION]: { slug: "fyziatria-a-rehabilitacia", enabled: true },
	[SK_NEUROLOGY]: { slug: "neurologicke-ambulancie", enabled: true },
	[SK_PSYCHIATRY]: { slug: "psychiatricke-ambulancie", enabled: true },
	[SK_PSYCHOLOGY]: { slug: "klinicki-psychologovia", enabled: true },
	[SK_ORTHOPAEDICS]: { slug: "ortopedicke-ambulancie", enabled: true },
	[SK_DERMATOLOGY]: { slug: "kozne-ambulancie", enabled: true },
	[SK_CARDIOLOGY]: { slug: "kardiologicke-ambulancie", enabled: true },
	[SK_ENT]: { slug: "orl-ambulancie", enabled: true },
	[SK_SPECIALIST]: { slug: "ine-specializovane-ambulancie", enabled: true },
	[SK_EMERGENCY]: { slug: SK_EMERGENCY_LISTING, enabled: true },
	[SK_DENTAL_EMERGENCY]: { slug: SK_EMERGENCY_LISTING, enabled: true },
	[SK_DIAGNOSTICS]: { slug: "laboratoria-a-zobrazovacie-vysetrenia", enabled: true },
	[SK_ONE_DAY_CARE]: { slug: "jednodnova-zdravotna-starostlivost", enabled: true },
	[SK_DAY_CENTRE]: { slug: "stacionare", enabled: true },
	[SK_HOSPITAL]: { slug: "nemocnice", enabled: true },
	[SK_POLYCLINIC]: { slug: "polikliniky", enabled: true },
	[SK_HOME_NURSING]: { slug: "domaca-osetrovatelska-starostlivost", enabled: true },
	[SK_NURSING_HOUSE]: { slug: SK_NURSING_LISTING, enabled: true },
	[SK_HOSPICE]: { slug: SK_NURSING_LISTING, enabled: true },
	[SK_SPA]: { slug: "kupele", enabled: true },
	[SK_PHARMACY]: { slug: SK_PHARMACY_LISTING, enabled: true },
	[SK_PHARMACY_BRANCH]: { slug: SK_PHARMACY_LISTING, enabled: true },
	[SK_HOSPITAL_PHARMACY]: { slug: SK_PHARMACY_LISTING, enabled: true },
	[SK_MEDICAL_SUPPLIES]: { slug: "vydajne-zdravotnickych-pomocok", enabled: true },
};

/**
 * The kind of a facility in the singular, as its page and cards name it
 * (`taxonomy.profession.*`), the register's word for one facility: "Všeobecná ambulancia pre
 * dospelých", "Ambulancia zubného lekárstva", "Lekáreň". Every page has one, so a facility named
 * after its doctor still says first what it is.
 */
export const SK_KIND_SLUGS: Readonly<Record<string, string>> = {
	[SK_GP]: "vseobecna-ambulancia-pre-dospelych",
	[SK_PAEDIATRIC_GP]: "vseobecna-ambulancia-pre-deti-a-dorast",
	[SK_GYNAECOLOGY]: "gynekologicko-porodnicka-ambulancia",
	[SK_DENTIST]: "ambulancia-zubneho-lekarstva",
	[SK_ORTHODONTICS]: "ambulancia-celustnej-ortopedie",
	[SK_DENTAL_HYGIENE]: "ambulancia-dentalnej-hygieny",
	[SK_INTERNAL_MEDICINE]: "ambulancia-vnutorneho-lekarstva",
	[SK_OPHTHALMOLOGY]: "oftalmologicka-ambulancia",
	[SK_SURGERY]: "chirurgicka-ambulancia",
	[SK_REHABILITATION]: "ambulancia-fyziatrie-balneologie-a-liecebnej-rehabilitacie",
	[SK_NEUROLOGY]: "neurologicka-ambulancia",
	[SK_PSYCHIATRY]: "psychiatricka-ambulancia",
	[SK_PSYCHOLOGY]: "ambulancia-klinickej-psychologie",
	[SK_ORTHOPAEDICS]: "ortopedicka-ambulancia",
	[SK_DERMATOLOGY]: "dermatovenerologicka-ambulancia",
	[SK_CARDIOLOGY]: "kardiologicka-ambulancia",
	[SK_ENT]: "otorinolaryngologicka-ambulancia",
	[SK_SPECIALIST]: "specializovana-ambulancia",
	[SK_EMERGENCY]: "ambulancia-pohotovostnej-sluzby",
	[SK_DENTAL_EMERGENCY]: "zubna-pohotovost",
	[SK_DIAGNOSTICS]: "zariadenie-spolocnych-vysetrovacich-a-liecebnych-zloziek",
	[SK_ONE_DAY_CARE]: "zariadenie-jednodnovej-zdravotnej-starostlivosti",
	[SK_DAY_CENTRE]: "stacionar",
	[SK_HOSPITAL]: "nemocnica",
	[SK_POLYCLINIC]: "poliklinika",
	[SK_HOME_NURSING]: "agentura-domacej-osetrovatelskej-starostlivosti",
	[SK_NURSING_HOUSE]: "dom-osetrovatelskej-starostlivosti",
	[SK_HOSPICE]: "hospic",
	[SK_SPA]: "kupelne-zariadenie",
	[SK_PHARMACY]: "verejna-lekaren",
	[SK_PHARMACY_BRANCH]: "pobocka-verejnej-lekarne",
	[SK_HOSPITAL_PHARMACY]: "nemocnicna-lekaren",
	[SK_MEDICAL_SUPPLIES]: "vydajna-zdravotnickych-pomocok",
};

/** The kind slug of a Slovak facility's profession (`SK_GP` → `vseobecna-ambulancia-pre-dospelych`). */
export function skKindSlugOf(professionCode: string | null | undefined): string | null {
	return professionCode ? (SK_KIND_SLUGS[professionCode] ?? null) : null;
}

export const SK_DEFAULT_PROFESSIONS = Object.keys(SK_PROFESSIONS);

/** The pharmacy kinds: what the regions' registers of human pharmacy (RHF) list. */
export const SK_PHARMACY_KINDS: readonly string[] = [
	SK_PHARMACY,
	SK_PHARMACY_BRANCH,
	SK_HOSPITAL_PHARMACY,
	SK_MEDICAL_SUPPLIES,
];

/** Lowercased, accents and dashes of every kind compared alike, spaces collapsed. */
function kindKey(value: string): string {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[–—-]/g, "-")
		.replace(/[„“"]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Kinds of facility the market leaves out: not a place a patient goes to (ambulance and
 * helicopter bases, a transport dispatch, a rescue service's own surgery, a tissue bank, a
 * research unit, a detention facility) or a temporary one (the Covid-era mobile sampling points).
 */
const SK_LEFT_OUT_KINDS: ReadonlySet<string> = new Set(
	[
		"ambulancia rýchlej zdravotnej pomoci",
		"ambulancia rýchlej zdravotnej pomoci S",
		"ambulancia rýchlej lekárskej pomoci",
		"ambulancia rýchlej lekárskej pomoci s vybavením mobilnej intenzívnej jednotky",
		"ambulancia rýchlej lekárskej pomoci v stretávacom režime RV",
		"ambulancia vrtuľníkovej záchrannej zdravotnej služby",
		"ambulancia špecializovanej prepravy",
		"dispečing dopravnej zdravotnej služby",
		"mobilné odberové miesto",
		"špecializovaná ambulancia Hasičského záchranného zboru",
		"špecializovaná ambulancia Horskej záchrannej služby",
		"tkanivové zariadenie",
		"zariadenie biomedicínskeho výskumu",
		"detenčný ústav",
		"detenčný ústav pre mladistvých",
	].map(kindKey),
);

/** Facility kinds by the register's word, each read as one profession. */
const SK_FACILITY_KINDS: ReadonlyMap<string, string> = new Map(
	(
		[
			["primárna gynekologicko-pôrodnícka ambulancia", SK_GYNAECOLOGY],
			["gynekologicko-pôrodnícka ambulancia", SK_GYNAECOLOGY],
			["ambulancia pediatrickej gynekológie", SK_GYNAECOLOGY],
			["ambulancia zubného lekárstva", SK_DENTIST],
			["ambulancia čeľustnej ortopédie", SK_ORTHODONTICS],
			["ambulancia dentálnej hygieny", SK_DENTAL_HYGIENE],
			["ambulancia vnútorného lekárstva", SK_INTERNAL_MEDICINE],
			["oftalmologická ambulancia", SK_OPHTHALMOLOGY],
			["ambulancia pediatrickej oftalmológie", SK_OPHTHALMOLOGY],
			["chirurgická ambulancia", SK_SURGERY],
			["ambulancia úrazovej chirurgie", SK_SURGERY],
			["ambulancia pediatrickej chirurgie", SK_SURGERY],
			["ambulancia fyziatrie, balneológie a liečebnej rehabilitácie", SK_REHABILITATION],
			["neurologická ambulancia", SK_NEUROLOGY],
			["ambulancia pediatrickej neurológie", SK_NEUROLOGY],
			["psychiatrická ambulancia", SK_PSYCHIATRY],
			["ambulancia detskej psychiatrie", SK_PSYCHIATRY],
			["ambulancia klinickej psychológie", SK_PSYCHOLOGY],
			["ortopedická ambulancia", SK_ORTHOPAEDICS],
			["dermatovenerologická ambulancia", SK_DERMATOLOGY],
			["kardiologická ambulancia", SK_CARDIOLOGY],
			["ambulancia pediatrickej kardiológie", SK_CARDIOLOGY],
			["otorinolaryngologická ambulancia", SK_ENT],
			["ambulancia pevnej ambulantnej pohotovostnej služby pre dospelých", SK_EMERGENCY],
			["ambulancia pevnej ambulantnej pohotovostnej služby pre deti a dorast", SK_EMERGENCY],
			["ambulancia zubno-lekárskej pohotovostnej služby", SK_DENTAL_EMERGENCY],
			["zariadenie spoločných vyšetrovacích a liečebných zložiek", SK_DIAGNOSTICS],
			["zariadenie na poskytovanie jednodňovej zdravotnej starostlivosti", SK_ONE_DAY_CARE],
			["stacionár", SK_DAY_CENTRE],
			["všeobecná nemocnica", SK_HOSPITAL],
			["špecializovaná nemocnica", SK_HOSPITAL],
			["liečebňa", SK_HOSPITAL],
			["poliklinika", SK_POLYCLINIC],
			["agentúra domácej ošetrovateľskej starostlivosti", SK_HOME_NURSING],
			["dom ošetrovateľskej starostlivosti", SK_NURSING_HOUSE],
			["hospic", SK_HOSPICE],
			["mobilný hospic", SK_HOSPICE],
			["prírodné liečebné kúpele", SK_SPA],
			["kúpeľná liečebňa", SK_SPA],
		] as const
	).map(([kind, profession]) => [kindKey(kind), profession]),
);

/** The register's kind of the general practices, adults' and children's alike. */
const SK_GENERAL_PRACTICE = kindKey("ambulancia všeobecnej ambulantnej zdravotnej starostlivosti");

/**
 * The profession of a facility of a region's register of health facilities (Register
 * zdravotníctva), from its kind (`DRUH_ZARIADENIA`, `F_Druh_zariadenia_`):
 * - a general practice is an adults' or a children's one by its name ("Všeobecná ambulancia pre
 *   deti a dorast"), else by the register's search words (`VLPDD` for children, `VLPD` for
 *   adults); one that says neither is an adults' one, as most are;
 * - every other outpatient practice (ambulancia) the table does not name is a specialist
 *   practice of another field (`SK_SPECIALIST`);
 * - `null` for a kind left out (an ambulance base, a mobile sampling point, a tissue bank) or one
 *   the register did not use when this was written, which the import counts.
 */
export function skProfessionOfFacilityKind(
	kind: string,
	name: string,
	searchWords?: string | null,
): string | null {
	const key = kindKey(kind);
	if (!key || SK_LEFT_OUT_KINDS.has(key)) return null;
	if (key === SK_GENERAL_PRACTICE) {
		const label = kindKey(name);
		if (/\bpre deti\b|\bdetsk[aá]\b|\bdorast/.test(label)) return SK_PAEDIATRIC_GP;
		if (/\bpre dospel/.test(label)) return SK_GP;
		if (/\bVLPDD\b/.test(searchWords ?? "")) return SK_PAEDIATRIC_GP;
		return SK_GP;
	}
	const known = SK_FACILITY_KINDS.get(key);
	if (known) return known;
	return key.includes("ambulancia") ? SK_SPECIALIST : null;
}

/** True for a kind of facility the market leaves out on purpose (`SK_LEFT_OUT_KINDS`). */
export function isSkLeftOutKind(kind: string): boolean {
	return SK_LEFT_OUT_KINDS.has(kindKey(kind));
}

/**
 * The profession of an outlet of a region's register of human pharmacy (Register humánnej
 * farmácie), from its type (`TYP_LEKARNE`, `F_typ_lekárne_`); null for a type the register did
 * not use when this was written.
 */
export function skProfessionOfPharmacyType(type: string): string | null {
	const key = kindKey(type);
	if (key === kindKey("verejná lekáreň")) return SK_PHARMACY;
	if (key === kindKey("pobočka verejnej lekárne")) return SK_PHARMACY_BRANCH;
	if (key === kindKey("nemocničná lekáreň s výdajom verejnosti")) return SK_HOSPITAL_PHARMACY;
	if (key.startsWith("vydajna") && key.includes("pomocok")) return SK_MEDICAL_SUPPLIES;
	return null;
}

/** Listing slug of a Slovak facility: its kind's listing (no specialty decides a listing). */
export function skListingSlugFor(
	professionCode: string,
	_specialtyCode?: string | null | undefined,
): string | null {
	return SK_PROFESSIONS[professionCode]?.slug ?? null;
}

/** Every Slovak listing slug. */
export function allSkListingSlugs(): Set<string> {
	return new Set(Object.values(SK_PROFESSIONS).map((profession) => profession.slug));
}

/** Every slug of the Slovak labels (`taxonomy.listing.*`, `taxonomy.profession.*`): listings and kinds. */
export function allSkTaxonomySlugs(): Set<string> {
	return new Set([...allSkListingSlugs(), ...Object.values(SK_KIND_SLUGS)]);
}

const SK_LISTING_SLUGS: ReadonlySet<string> = allSkListingSlugs();

/**
 * First URL segments of the Slovak pages that can never be a listing slug: the Slovak route
 * segments of the market (`/sk/zariadenie/…`, `/sk/adresar`) and the technical ones.
 */
export const SK_RESERVED_SEGMENTS = [
	"zariadenie",
	"organizacia",
	"adresar",
	"vyhladavanie",
	"o-projekte",
	"udaje",
	"pristupnost",
	"ochrana-osobnych-udajov",
	"pravne-informacie",
	"podmienky-pouzivania",
	"pro",
	"rdv",
	"alerte-nouveaux-patients",
	"api",
	"opposition-demarchage",
	"open-source",
	"guides",
	"og",
	"sitemaps",
	"_ui",
	"on-duty-pharmacies",
	"locum",
	"na-vas-web",
	"open-data",
] as const;

/** True when `slug` can be served as a Slovak listing page. */
export function isSkListingSlug(slug: string): boolean {
	return !(SK_RESERVED_SEGMENTS as readonly string[]).includes(slug) && SK_LISTING_SLUGS.has(slug);
}

/**
 * The profession code whose listing a slug is (`lekarne` → `SK_PHARMACY`), if any: the first of a
 * listing's kinds (`zubne-ambulancie` → `SK_DENTIST`).
 */
export function skProfessionOfListingSlug(slug: string): string | undefined {
	return Object.entries(SK_PROFESSIONS).find(([, profession]) => profession.slug === slug)?.[0];
}

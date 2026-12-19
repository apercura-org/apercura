import {
	type BeIdScheme,
	beDisplayId,
	declaredSpecialties,
	isHrDerivedScheme,
} from "@apercura/core";
import { deOsmObject, IE_HSE_ATLAS_DATE } from "@apercura/core/country";
import {
	CZ_SPECIALIST,
	ES_MEDICAL_PRACTICE,
	ES_OTHER_PRACTICE,
	isHrFacilityProfession,
	isProtectedTitle,
	PL_SPECIALIST,
} from "@apercura/core/taxonomy";
import { Fact, FactList } from "@apercura/ui";
import { getFormatter, getTranslations } from "next-intl/server";
import { ExternalLink } from "~/components/institutional";
import { TextLink } from "~/components/text-link";
import { CATALOG_LANGUAGES } from "~/i18n/locales";
import type { Locale } from "~/i18n/routing";
import { irishFacilityFacts } from "~/lib/irish-facility";
import { IE_HSE_SOURCES } from "~/lib/market";
import { rhythm, sectionTitle } from "~/lib/rhythm";
import { swissFacilityFacts } from "~/lib/swiss-facility";
import type { PractitionerPage } from "~/server/queries/practitioner";

/**
 * "Profession and qualifications": the facts the register gives, as each market's register
 * names them (France's other skills, Austria's other specialties, a Czech facility's fields of
 * care, a Spanish centre's care units, a German hospital's departments, an Estonian provider's
 * licences…), spaced label over value. Every fact the market lists is printed, or named on
 * the block's "Not provided" line.
 */
export async function ProfessionSection({
	page,
	locale,
	professionLabel,
	listingLabel,
	specialty,
	identifier,
	hoursWithPlaces,
}: {
	page: PractitionerPage;
	locale: Locale;
	/** The profession or kind of place, in words ("Médecin", "Reha-Klinik"). */
	professionLabel: string;
	/** The listing the page belongs to ("Médecin généraliste"). */
	listingLabel: string;
	/** The specialty, when the listing is one ("Cardiologue"). */
	specialty: string | null;
	/** The register number as printed. */
	identifier: string;
	/** Each place says its opening hours, or that none are provided: not repeated here. */
	hoursWithPlaces: boolean;
}) {
	const t = await getTranslations({ locale, namespace: "PractitionerPage" });
	const tP = await getTranslations({ locale, namespace: "Practitioner" });
	const tSite = await getTranslations({ locale, namespace: "Site" });
	const { payload } = page;
	const tProfile = await getTranslations({ locale, namespace: "Profile" });
	// France's protected titles (osteopaths, psychologists…): the profession says it is not a
	// health profession of the public health code, and what the Assurance Maladie does not pay.
	const protectedTitle = payload.country === "FR" && isProtectedTitle(payload.professionCode);
	// The specialties a claimed practitioner declared, from the closed list of their profession.
	const declared =
		payload.country === "FR"
			? declaredSpecialties(payload.professionCode, payload.profile?.expertises)
			: [];
	const austrian = payload.country === "AT";
	// Czechia lists facilities: no person, but a specialist's practice has its field and every
	// facility the fields of care the register gives it ("obory péče").
	const czech = payload.country === "CZ";
	// The UK lists practices: no specialty, no other qualification, no person; a Scottish GP
	// practice that dispenses says so (it is not listed again as a pharmacy).
	const practice = payload.country === "GB";
	const dispensing =
		practice && payload.qualifications.some((item) => item.source === "gb-dispensing");
	// Italy lists places: a pharmacy's type when it is a branch or a dispensary, a hospital's type
	// and its areas of inpatient care with their beds, as the Ministry of Health names them.
	const italian = payload.country === "IT";
	const italianType = italian
		? (payload.qualifications.find(
				(item) => (item.source === "tipologia" || item.source === "tipo-struttura") && item.label,
			)?.label ?? null)
		: null;
	const italianBeds = italian
		? payload.qualifications
				.filter((item) => item.source === "disciplina" && item.label)
				.map((item) => item.label as string)
		: [];
	// France: the registry's other skills. Austria: the other specialties of the lists ("Fach").
	// Czechia: every field of care of the facility.
	const otherQualifications = payload.qualifications
		.filter((item) =>
			czech
				? item.source === "obor" && item.label
				: austrian
					? item.source === "fach" && item.code !== payload.primarySpecialtyCode && item.label
					: item.source === "savoir_faire" && item.typeCode !== "S" && item.label,
		)
		.map((item) => item.label as string);
	// A Czech specialist's field as the register names it (`kardiologie`), else its listing.
	const czechSpecialty =
		czech && payload.professionCode === CZ_SPECIALIST
			? (payload.qualifications.find(
					(item) => item.source === "obor" && item.code === payload.primarySpecialtyCode,
				)?.label ?? (payload.primarySpecialtyCode ? listingLabel : null))
			: null;
	// Spain lists centres: a practice has its specialty (the register's care unit it is listed
	// under), every centre the care units of its "oferta asistencial" and its ownership.
	const spanish = payload.country === "ES";
	const spanishUnits = spanish
		? payload.qualifications
				.filter((item) => item.source === "oferta" && item.label)
				.map((item) => item.label as string)
		: [];
	const spanishPractice =
		spanish &&
		(payload.professionCode === ES_MEDICAL_PRACTICE ||
			payload.professionCode === ES_OTHER_PRACTICE);
	const spanishSpecialty = spanishPractice
		? (payload.qualifications.find(
				(item) => item.source === "oferta" && item.code === payload.primarySpecialtyCode,
			)?.label ?? (payload.primarySpecialtyCode ? listingLabel : null))
		: null;
	const ownership = spanish
		? (payload.qualifications.find((item) => item.source === "dependencia") ?? null)
		: null;
	// Germany lists facilities: a hospital or clinic has its departments, its emergency care
	// level and modules, the kind of its operator and of the facility (the Destatis directory's
	// words, in German); a Thuringian pharmacy whether it is a main pharmacy or a branch and its
	// accessibility as the Land publishes it; a care home whether it offers short-term care, a
	// hospice whether it is a stationary hospice or an ambulant hospice service (#327).
	const german = payload.country === "DE";
	const germanLabels = (source: string) =>
		german
			? payload.qualifications
					.filter((item) => item.source === source && item.label)
					.map((item) => item.label as string)
			: [];
	// A practice OpenStreetMap maps (#376): its fields, its own website, and its object, where
	// anyone fixes what is wrong.
	const osmObject =
		german && payload.idScheme === "DE-OSM" ? deOsmObject(payload.nationalId) : null;
	const osmWebsite = osmObject ? (germanLabels("website")[0] ?? null) : null;
	const germanFacts = german
		? [
				{ key: "fields", values: germanLabels("fachrichtung") },
				{ key: "departments", values: germanLabels("fachabteilung") },
				{
					key: "emergencyCare",
					values: [...germanLabels("notfallstufe"), ...germanLabels("notfallmodul")],
				},
				{ key: "facilityType", values: germanLabels("einrichtungstyp") },
				{ key: "operator", values: germanLabels("traeger") },
				{ key: "pharmacyType", values: germanLabels("apotheke") },
				{ key: "careOffer", values: germanLabels("pflegeangebot") },
				{ key: "hospiceType", values: germanLabels("hospiz") },
				{ key: "accessibility", values: germanLabels("barrierefreiheit") },
			].filter(
				(fact) =>
					fact.values.length > 0 ||
					// A hospital or clinic without departments says so; a pharmacy, care home or
					// hospice has none.
					(fact.key === "departments" &&
						(payload.idScheme === "DE-KHV" || payload.idScheme === "DE-RHV")),
			)
		: [];
	// Estonia lists providers and pharmacies: a provider's activity licences, each with its number
	// and kind (every page about a provider prints its licence numbers, Advertising Act § 22(3)),
	// the kind of hospital and the services of its places of activity, in the register's words;
	// a pharmacy's licence number at the State Agency of Medicines.
	const estonian = payload.country === "EE";
	const estonianOf = (source: string) =>
		estonian ? payload.qualifications.filter((item) => item.source === source) : [];
	const estonianLicences = estonianOf("tegevusluba");
	const estonianHospitalKinds = estonianOf("haiglaliik")
		.map((item) => item.label)
		.filter((label): label is string => Boolean(label));
	const estonianServices = estonianOf("teenus")
		.map((item) => item.label)
		.filter((label): label is string => Boolean(label));
	const estonianPharmacyLicences = estonianOf("apteegi-tegevusluba");
	// Norway lists establishments of the Central Coordinating Register for Legal Entities: their
	// organisation number, the industry they registered (SN2025, in the register's words) and,
	// for a public or foundation-run establishment, the body that runs it.
	const norwegian = payload.country === "NO";
	const norwegianOf = (source: string) =>
		norwegian ? payload.qualifications.filter((item) => item.source === source) : [];
	const norwegianIndustries = norwegianOf("naeringskode");
	const norwegianOwners = norwegianOf("eier")
		.map((item) => item.label)
		.filter((label): label is string => Boolean(label));
	// Finland lists the public service locations of the Finnish Service Catalogue: the services
	// given there and the organisation that describes them (a wellbeing services county, HUS), in
	// the catalogue's words.
	const finnish = payload.country === "FI";
	const finnishOf = (source: string) =>
		finnish
			? payload.qualifications
					.filter((item) => item.source === source)
					.map((item) => item.label)
					.filter((label): label is string => Boolean(label))
			: [];
	const finnishServices = finnishOf("palvelu");
	const finnishOrganisers = finnishOf("jarjestaja");
	// Cyprus lists the facilities of the Ministry of Health's lists: a private pharmacy with its
	// registration number in the Pharmaceutical Services' list, a state hospital or health centre
	// as the state's.
	const cypriot = payload.country === "CY";
	// The Netherlands lists places of care: a pharmacy by its KvK establishment number where the
	// IGJ register gives one, a hospital location by RIVM's location number. The register's
	// pharmacists are never read.
	const dutch = payload.country === "NL";
	// Belgium lists places of care: a Flemish site by its facility's number in CoBRHA (the federal
	// database of care providers, as the Department of Care lists it), a Walloon care home by its
	// number at the Public Service of Wallonia. No person's name is ever read.
	const belgian = payload.country === "BE";
	// Denmark lists the Medicines Agency's pharmacies and their branches: a pharmacy by its number,
	// a branch by its pharmacy's and its own, as the agency's list numbers them. The pharmacist who
	// holds the licence is never read.
	const danish = payload.country === "DK";

	// Slovakia lists the facilities and pharmacies of two regions' eVÚC registers: a pharmacy and a
	// Trnava facility by their number in their register, a Banská Bystrica facility by its register
	// alone (it numbers providers, not facilities). The professional representative the registers
	// name is never read.
	const slovak = payload.country === "SK";
	// Iceland lists the Medicines Agency's pharmacies, their branches and the medical centres it
	// supervises: its lists number nothing, so a page says which list names it, and its key is the
	// one Apercura derives from its name. The pharmacist who holds the licence is never read.
	const icelandic = payload.country === "IS";
	const icelandicKind =
		payload.idScheme === "IS-UTIBU"
			? "branch"
			: payload.idScheme === "IS-LAEKNASTOD"
				? "medicalCentre"
				: "pharmacy";
	// Sweden lists facilities: a pharmacy's GLN, its licence (Läkemedelsverket's case number and
	// the day it took effect) and the company that holds it; a health centre's HSA-id and the care
	// provider that runs it. A holder that is a person is never stored.
	const swedish = payload.country === "SE";
	const swedishOf = (source: string) =>
		swedish ? payload.qualifications.filter((item) => item.source === source) : [];
	const swedishLicence = swedishOf("tillstand")[0] ?? null;
	const swedishLicenceFrom =
		swedishLicence?.label && /^\d{4}-\d{2}-\d{2}$/.test(swedishLicence.label)
			? (await getFormatter({ locale })).dateTime(new Date(`${swedishLicence.label}T12:00:00Z`), {
					dateStyle: "long",
					timeZone: "UTC",
				})
			: null;
	const swedishHolder = swedishOf("tillstandshavare")[0] ?? null;
	const swedishOperators = swedishOf("vardgivare")
		.map((item) => item.label)
		.filter((label): label is string => Boolean(label));
	// Switzerland lists facilities: a hospital's type, activities, services and offer as the
	// FOPH's figures give them, its ownership and operator, and its category as its canton's list
	// names it (in that list's language).
	const swiss = payload.country === "CH";
	// Lithuania lists licensed institutions: every service VASPVT licenses at the address, in the
	// register's words.
	const lithuanian = payload.country === "LT";
	const lithuanianServices = lithuanian
		? payload.qualifications
				.filter((item) => item.source === "paslauga" && item.label)
				.map((item) => item.label as string)
		: [];
	const language = CATALOG_LANGUAGES[locale];
	const swissFacts = swiss ? swissFacilityFacts(payload.qualifications, language) : null;
	// Poland lists establishments: their kind of activity, the kinds of their cells (clinics,
	// wards, laboratories) as the ministry's dictionary names them, their beds, their ownership and,
	// for an operator that is not a natural person, the operating entity, from RPWDL.
	const polish = payload.country === "PL";
	const polishFact = (source: string) =>
		polish ? payload.qualifications.filter((item) => item.source === source) : [];
	const polishFacts = polish
		? {
				activityKind: polishFact("rodzaj")[0]?.code ?? null,
				cells: polishFact("komorka")
					.map((item) => item.label)
					.filter((label): label is string => Boolean(label)),
				beds: Number(polishFact("lozka")[0]?.label ?? 0) || null,
				ownership: polishFact("forma")[0]?.code ?? null,
				operator: polishFact("podmiot")[0]?.label ?? null,
			}
		: null;
	// Ireland lists facilities: a hospital's kind as the HSE's Health Atlas names it, a nursing
	// home's places for residents and its inspection reports on HIQA's website, who runs it. The
	// HSE's hospitals and health centres are a March 2020 snapshot, which their page says.
	const irish = payload.country === "IE";
	const irishFacts = irish ? irishFacilityFacts(payload.qualifications) : null;
	const atlasDate =
		irish && payload.activities.some((activity) => IE_HSE_SOURCES.has(activity.source ?? ""))
			? (await getFormatter({ locale })).dateTime(new Date(`${IE_HSE_ATLAS_DATE}-01T12:00:00Z`), {
					month: "long",
					year: "numeric",
					timeZone: "UTC",
				})
			: null;
	// Slovenia lists its personal doctors: at each practice, the insurer's activity and whether
	// the doctor still takes new patients, dated by the list it comes from.
	const slovenian = payload.country === "SI";
	// Croatia lists its contracted doctors as HZZO publishes them: the practice and its activity
	// say it all, with no specialty or qualification of their own.
	const croatian = payload.country === "HR";
	// A Croatian institution of HZZO's other lists: its code in its list, its contracted activities
	// and, for home nursing, the municipalities it serves, in the list's words.
	const croatianInstitution = croatian && isHrFacilityProfession(payload.professionCode);
	const croatianOf = (source: string) =>
		croatianInstitution
			? payload.qualifications
					.filter((item) => item.source === source && item.label)
					.map((item) => item.label as string)
			: [];
	const croatianActivities = croatianOf("hr-hzzo-djelatnost");
	const croatianAreas = croatianOf("hr-hzzo-podrucje");
	// The pharmacies' and hospitals' lists number none of them: no code to print, only the list.
	const croatianCode = croatianInstitution && !isHrDerivedScheme(payload.idScheme);
	// Latvia lists places: a GP practice names its GPs as the National Health Service publishes
	// them; a pharmacy says whether it is a pharmacy or a branch.
	const latvian = payload.country === "LV";
	const latvianGps = latvian
		? payload.qualifications
				.filter((item) => item.source === "gimenes_arsts" && item.label)
				.map((item) => item.label as string)
		: [];
	const latvianPharmacy = latvian
		? (payload.qualifications.find((item) => item.source === "aptieka")?.code ?? null)
		: null;
	/** A list of lowercase labels as a sentence-case value ("Acute care, psychiatry"). */
	const listValue = (labels: string[]) => {
		const value = labels.join(", ");
		return value ? value.charAt(0).toLocaleUpperCase(locale) + value.slice(1) : null;
	};
	return (
		<section aria-labelledby="profession-heading" className={rhythm.section}>
			<h2 id="profession-heading" className={sectionTitle}>
				{croatianInstitution ? t("croatianFacts.heading") : t("professionHeading")}
			</h2>
			<FactList missing={(fields) => tP("notProvidedList", { fields })}>
				<Fact
					label={croatianInstitution ? t("croatianFacts.kind") : tP("fields.profession")}
					value={
						protectedTitle ? (
							<>
								{professionLabel}
								<span data-protected-title className="mt-1 block text-meta text-ink-muted">
									{tP("protectedTitle", {
										kind: payload.professionCode === "93" ? "psychologist" : "other",
									})}
								</span>
							</>
						) : (
							professionLabel
						)
					}
				/>
				{payload.idScheme === "MT-OSM" ? (
					<Fact
						label="OpenStreetMap"
						value={
							<ExternalLink
								href={`https://www.openstreetmap.org/node/${payload.nationalId.slice(1)}`}
								externalLabel={tSite("externalLink")}
							>
								{payload.nationalId}
							</ExternalLink>
						}
					/>
				) : practice ? (
					dispensing ? (
						<Fact label={t("britishFacts.dispensing")} value={t("britishFacts.dispensingValue")} />
					) : null
				) : swedish ? (
					<>
						<Fact
							label={
								payload.idScheme === "SE-HSA" ? t("swedishFacts.hsaId") : t("swedishFacts.gln")
							}
							value={
								<>
									<span className="tabular-nums">{identifier}</span>
									<span className="mt-1 block text-meta text-ink-muted">
										{payload.idScheme === "SE-HSA"
											? t("swedishFacts.hsaIdNote")
											: t("swedishFacts.glnNote")}
									</span>
								</>
							}
						/>
						{swedishLicence ? (
							<Fact
								label={t("swedishFacts.licence")}
								value={
									<>
										<span className="tabular-nums">{swedishLicence.code}</span>
										{swedishLicenceFrom ? (
											<span className="mt-1 block text-meta text-ink-muted">
												{t("swedishFacts.licenceFrom", { date: swedishLicenceFrom })}
											</span>
										) : null}
									</>
								}
							/>
						) : null}
						{swedishHolder?.label ? (
							<Fact
								label={t("swedishFacts.holder")}
								value={
									<>
										<span lang="sv">{swedishHolder.label}</span>
										{swedishHolder.code ? (
											<span className="mt-1 block text-meta text-ink-muted tabular-nums">
												{t("swedishFacts.holderNumber", { number: swedishHolder.code })}
											</span>
										) : null}
									</>
								}
							/>
						) : null}
						{swedishOperators.length > 0 ? (
							<Fact
								label={t("swedishFacts.operator")}
								value={<span lang="sv">{swedishOperators.join(", ")}</span>}
							/>
						) : null}
					</>
				) : lithuanian ? (
					<Fact
						label={t("licensedServices")}
						value={
							lithuanianServices.length > 0 ? (
								<span lang="lt">{lithuanianServices.join(", ")}</span>
							) : null
						}
					/>
				) : slovak ? (
					payload.idScheme === "SK-BBSK" ? (
						<Fact
							label={t("slovakFacts.register")}
							value={
								<>
									<span lang="sk">{t("slovakFacts.registerValue")}</span>
									<span className="mt-1 block text-meta text-ink-muted">
										{t("slovakFacts.registerNote")}
									</span>
								</>
							}
						/>
					) : (
						<Fact
							label={
								payload.idScheme === "SK-TTSK"
									? t("slovakFacts.facilityNumber")
									: t("slovakFacts.pharmacyNumber")
							}
							value={
								<>
									<span className="tabular-nums">{payload.nationalId}</span>
									<span className="mt-1 block text-meta text-ink-muted">
										{payload.idScheme === "SK-TTSK"
											? t("slovakFacts.ttskFacilityNote")
											: payload.idScheme === "SK-TTSK-LEK"
												? t("slovakFacts.ttskPharmacyNote")
												: t("slovakFacts.bbskPharmacyNote")}
									</span>
								</>
							}
						/>
					)
				) : belgian ? (
					<Fact
						label={
							payload.idScheme === "BE-VAZG"
								? t("belgianFacts.cobrha")
								: payload.idScheme === "BE-RIZIV"
									? t("belgianFacts.riziv")
									: t("belgianFacts.spw")
						}
						value={
							<>
								<span className="tabular-nums">
									{beDisplayId(payload.idScheme as BeIdScheme, payload.nationalId)}
								</span>
								<span className="mt-1 block text-meta text-ink-muted">
									{payload.idScheme === "BE-VAZG"
										? t("belgianFacts.cobrhaNote")
										: payload.idScheme === "BE-RIZIV"
											? t("belgianFacts.rizivNote")
											: t("belgianFacts.spwNote")}
								</span>
							</>
						}
					/>
				) : dutch ? (
					payload.idScheme === "NL-KVK" || payload.idScheme === "NL-RIVM" ? (
						<Fact
							label={
								payload.idScheme === "NL-KVK"
									? t("dutchFacts.establishment")
									: t("dutchFacts.location")
							}
							value={
								<>
									<span className="tabular-nums">{payload.nationalId}</span>
									<span className="mt-1 block text-meta text-ink-muted">
										{payload.idScheme === "NL-KVK"
											? t("dutchFacts.establishmentNote")
											: t("dutchFacts.locationNote")}
									</span>
								</>
							}
						/>
					) : (
						<Fact label={t("dutchFacts.register")} value={t("dutchFacts.registered")} />
					)
				) : danish ? (
					<Fact
						label={
							payload.nationalId.includes("f")
								? t("danishFacts.branchNumber")
								: t("danishFacts.pharmacyNumber")
						}
						value={
							<>
								<span className="tabular-nums">{identifier}</span>
								<span className="mt-1 block text-meta text-ink-muted">
									{payload.nationalId.includes("f")
										? t("danishFacts.branchNote", {
												pharmacy: payload.nationalId.split("f")[0] ?? "",
											})
										: t("danishFacts.pharmacyNote")}
								</span>
							</>
						}
					/>
				) : payload.idScheme === "IS-OSM" ? (
					<Fact
						label={t("icelandicFacts.register")}
						value={
							<a
								className="link"
								href={"https://www.openstreetmap.org/node/" + payload.nationalId.slice(1)}
							>
								OpenStreetMap · {payload.nationalId}
							</a>
						}
					/>
				) : icelandic ? (
					<Fact
						label={t("icelandicFacts.register")}
						value={
							<>
								{t(`icelandicFacts.${icelandicKind}`)}
								<span className="mt-1 block text-meta text-ink-muted">
									{t("icelandicFacts.keyNote", { key: identifier })}
								</span>
							</>
						}
					/>
				) : cypriot ? (
					payload.idScheme === "CY-FARM" ? (
						<Fact
							label={t("cypriotFacts.registration")}
							value={
								<>
									<span className="tabular-nums">{payload.nationalId}</span>
									<span className="mt-1 block text-meta text-ink-muted">
										{t("cypriotFacts.registrationNote")}
									</span>
								</>
							}
						/>
					) : (
						<Fact label={t("cypriotFacts.operator")} value={t("cypriotFacts.stateFacility")} />
					)
				) : norwegian ? (
					<>
						<Fact
							label={t("norwegianFacts.orgNumber")}
							value={
								<>
									<span className="tabular-nums">{identifier}</span>
									<span className="mt-1 block text-meta text-ink-muted">
										{t("norwegianFacts.orgNumberNote")}
									</span>
								</>
							}
						/>
						{norwegianIndustries.length > 0 ? (
							<Fact
								label={t("norwegianFacts.industry")}
								value={
									<ul className="flex flex-col gap-1">
										{norwegianIndustries.map((industry) => (
											<li key={industry.code}>
												<span className="tabular-nums">{industry.code}</span>
												{industry.label ? (
													<>
														{" · "}
														<span lang="nb">{industry.label}</span>
													</>
												) : null}
											</li>
										))}
									</ul>
								}
							/>
						) : null}
						{norwegianOwners.length > 0 ? (
							<Fact
								label={t("norwegianFacts.owner")}
								value={<span lang="nb">{norwegianOwners.join(", ")}</span>}
							/>
						) : null}
					</>
				) : latvian ? (
					<>
						{payload.idScheme === "LV-GP" ? (
							<Fact
								label={t("latvianFacts.gps")}
								value={latvianGps.length > 0 ? latvianGps.join(", ") : null}
							/>
						) : null}
						{latvianPharmacy ? (
							<Fact
								label={t("latvianFacts.pharmacyType")}
								value={
									latvianPharmacy === "branch"
										? t("latvianFacts.pharmacyBranch")
										: t("latvianFacts.pharmacyMain")
								}
							/>
						) : null}
					</>
				) : estonian ? (
					<>
						{payload.idScheme === "EE-TTL" ? (
							<Fact
								label={t("estonianFacts.licences")}
								value={
									estonianLicences.length > 0 ? (
										<>
											<ul className="flex flex-col gap-1">
												{estonianLicences.map((licence) => (
													<li key={licence.code}>
														<span className="tabular-nums">{licence.code}</span>
														{licence.label ? (
															<>
																{" · "}
																<span lang="et">{licence.label}</span>
															</>
														) : null}
													</li>
												))}
											</ul>
											<span className="mt-1 block text-meta text-ink-muted">
												{t("estonianFacts.licenceNote")}
											</span>
										</>
									) : null
								}
							/>
						) : null}
						{estonianHospitalKinds.length > 0 ? (
							<Fact
								label={t("estonianFacts.hospitalKind")}
								value={<span lang="et">{estonianHospitalKinds.join(", ")}</span>}
							/>
						) : null}
						{estonianServices.length > 0 ? (
							<Fact
								label={t("estonianFacts.services")}
								value={<span lang="et">{listValue(estonianServices)}</span>}
							/>
						) : null}
						{estonianPharmacyLicences.length > 0 ? (
							<Fact
								label={t("estonianFacts.pharmacyLicence")}
								value={
									<span className="tabular-nums">
										{estonianPharmacyLicences.map((licence) => licence.code).join(", ")}
									</span>
								}
							/>
						) : null}
					</>
				) : finnish ? (
					<>
						{finnishOrganisers.length > 0 ? (
							<Fact
								label={t("finnishFacts.organiser")}
								value={<span lang="fi">{finnishOrganisers.join(", ")}</span>}
							/>
						) : null}
						<Fact
							label={t("finnishFacts.services")}
							value={
								finnishServices.length > 0 ? (
									<span lang="fi">{listValue(finnishServices)}</span>
								) : null
							}
						/>
					</>
				) : german ? (
					<>
						{germanFacts.map((fact) => (
							<Fact
								key={fact.key}
								label={t(`germanFacts.${fact.key}` as never)}
								value={
									fact.values.length > 0 ? <span lang="de">{fact.values.join(", ")}</span> : null
								}
							/>
						))}
						{osmWebsite ? (
							<Fact
								label={t("germanFacts.website")}
								value={
									// A mapper's link: followed by no crawler on the page's word.
									<TextLink
										href={osmWebsite}
										rel="nofollow ugc noopener noreferrer"
										externalLabel={tSite("externalLink")}
									>
										{websiteLabel(osmWebsite)}
									</TextLink>
								}
							/>
						) : null}
						{osmObject ? (
							<Fact
								label={t("germanFacts.openStreetMap")}
								value={
									<span data-osm-object={`${osmObject.type}/${osmObject.id}`}>
										<ExternalLink href={osmObject.url} externalLabel={tSite("externalLink")}>
											{t("germanFacts.osmView")}
										</ExternalLink>
										{" · "}
										<ExternalLink href={osmObject.editUrl} externalLabel={tSite("externalLink")}>
											{t("germanFacts.osmEdit")}
										</ExternalLink>
									</span>
								}
							/>
						) : null}
					</>
				) : spanish ? (
					<>
						{spanishPractice ? (
							<Fact label={tP("fields.specialty")} value={spanishSpecialty} />
						) : null}
						<Fact
							label={t("fieldsOfCare")}
							value={spanishUnits.length > 0 ? spanishUnits.join(", ") : null}
						/>
						<Fact
							label={t("ownership")}
							value={
								ownership
									? t(ownership.code === "PUBLIC" ? "ownershipPublic" : "ownershipPrivate")
									: null
							}
						/>
					</>
				) : italian ? (
					<>
						{italianType ? (
							<Fact label={t("facilityType")} value={<span lang="it">{italianType}</span>} />
						) : null}
						{italianBeds.length > 0 ? (
							<Fact label={t("beds")} value={<span lang="it">{italianBeds.join(", ")}</span>} />
						) : null}
					</>
				) : swissFacts ? (
					<>
						{swissFacts.hospitalType ? (
							<Fact label={t("swiss.hospitalType")} value={swissFacts.hospitalType} />
						) : null}
						{swissFacts.activities.length > 0 ? (
							<Fact
								label={t("swiss.activities")}
								value={listValue(
									swissFacts.activities.map((code) => t("swiss.activity", { code })),
								)}
							/>
						) : null}
						{swissFacts.offers.length > 0 ? (
							<Fact
								label={t("swiss.offer")}
								value={listValue(swissFacts.offers.map((code) => t("swiss.offerKind", { code })))}
							/>
						) : null}
						{swissFacts.services.length > 0 ? (
							<Fact
								label={t("swiss.services")}
								value={
									<>
										{swissFacts.services.map((code) => t("swiss.service", { code })).join(" ")}
										<span className="mt-1 block text-meta text-ink-muted">
											{t("swiss.servicesNote")}
										</span>
									</>
								}
							/>
						) : null}
						{swissFacts.ownership ? (
							<Fact
								label={t("ownership")}
								value={t(
									swissFacts.ownership === "public" ? "ownershipPublic" : "ownershipPrivate",
								)}
							/>
						) : null}
						{swissFacts.operator ? (
							<Fact label={t("swiss.operator")} value={swissFacts.operator} />
						) : null}
						{swissFacts.categories.length > 0 ? (
							<Fact
								label={t("swiss.category")}
								value={swissFacts.categories.map((category, index) => (
									<span key={`${category.language}-${category.label}`}>
										{index > 0 ? ", " : null}
										<span lang={category.language}>{category.label}</span>
									</span>
								))}
							/>
						) : null}
					</>
				) : polishFacts ? (
					<>
						{payload.professionCode === PL_SPECIALIST && payload.primarySpecialtyCode ? (
							<Fact label={tP("fields.specialty")} value={listingLabel} />
						) : null}
						{polishFacts.activityKind ? (
							<Fact
								label={t("polish.activityKind")}
								value={t("polish.activity", { code: polishFacts.activityKind })}
							/>
						) : null}
						<Fact
							label={t("polish.cells")}
							value={
								polishFacts.cells.length > 0 ? (
									<span lang="pl">{listValue(polishFacts.cells)}</span>
								) : null
							}
						/>
						{polishFacts.beds ? (
							<Fact
								label={t("beds")}
								value={new Intl.NumberFormat(locale).format(polishFacts.beds)}
							/>
						) : null}
						{polishFacts.ownership ? (
							<Fact
								label={t("ownership")}
								value={t(
									polishFacts.ownership === "PUBLIC" ? "ownershipPublic" : "ownershipPrivate",
								)}
							/>
						) : null}
						{polishFacts.operator ? (
							<Fact
								label={t("polish.operator")}
								value={<span lang="pl">{polishFacts.operator}</span>}
							/>
						) : null}
					</>
				) : irishFacts ? (
					<>
						{irishFacts.hospitalKind ? (
							<Fact label={t("irish.hospitalKind")} value={irishFacts.hospitalKind} />
						) : null}
						{irishFacts.capacity ? (
							<Fact
								label={t("irish.capacity")}
								value={t("irish.capacityValue", { count: irishFacts.capacity })}
							/>
						) : null}
						{irishFacts.operator ? (
							<Fact
								label={t("irish.operator")}
								value={
									irishFacts.operator.kind === "hse"
										? t("irish.operatorHse")
										: irishFacts.operator.name
								}
							/>
						) : null}
						{irishFacts.hiqaUrl ? (
							<Fact
								label={t("irish.inspections")}
								value={
									<ExternalLink href={irishFacts.hiqaUrl} externalLabel={tSite("externalLink")}>
										{t("irish.hiqaLink")}
									</ExternalLink>
								}
							/>
						) : null}
					</>
				) : croatianInstitution ? (
					<>
						{croatianCode ? (
							<Fact
								label={t("croatianFacts.code")}
								value={
									<>
										<span className="tabular-nums">{identifier}</span>
										<span className="mt-1 block text-meta text-ink-muted">
											{t("croatianFacts.codeNote")}
										</span>
									</>
								}
							/>
						) : (
							<Fact label={t("croatianFacts.listed")} value={t("croatianFacts.listedValue")} />
						)}
						{croatianActivities.length > 0 ? (
							<Fact
								label={t("croatianFacts.activities")}
								value={<span lang="hr">{listValue(croatianActivities)}</span>}
							/>
						) : null}
						{croatianAreas.length > 0 ? (
							<Fact
								label={t("croatianFacts.areas")}
								value={<span lang="hr">{croatianAreas.join(", ")}</span>}
							/>
						) : null}
					</>
				) : slovenian || croatian ? null : czech ? (
					<>
						{payload.professionCode === CZ_SPECIALIST ? (
							<Fact label={tP("fields.specialty")} value={czechSpecialty} />
						) : null}
						<Fact
							label={t("fieldsOfCare")}
							value={otherQualifications.length > 0 ? otherQualifications.join(", ") : null}
						/>
					</>
				) : (
					<>
						<Fact label={tP("fields.specialty")} value={specialty} />
						<Fact
							label={t("otherQualifications")}
							value={
								otherQualifications.length > 0 ? (
									<span lang={austrian ? "de" : "fr"}>{otherQualifications.join(", ")}</span>
								) : null
							}
						/>
						{declared.length > 0 ? (
							<Fact
								label={t("declaredSpecialties")}
								value={
									<>
										{declared.map((code) => tProfile(`expertise.${code}`)).join(", ")}
										<span className="mt-1 block text-meta text-ink-muted">
											{t("declaredSpecialtiesNote")}
										</span>
									</>
								}
							/>
						) : null}
					</>
				)}
				{hoursWithPlaces ? null : <Fact label={tP("fields.hours")} />}
			</FactList>
			{atlasDate ? (
				<p data-atlas-note className="max-w-[65ch] text-body text-ink-muted">
					{t("irish.atlasNote", { date: atlasDate })}
				</p>
			) : null}
		</section>
	);
}

/** A website as its link reads: its host and path, without the scheme or a trailing slash. */
export function websiteLabel(url: string): string {
	return url
		.replace(/^https?:\/\//i, "")
		.replace(/^www\./i, "")
		.replace(/\/$/, "");
}

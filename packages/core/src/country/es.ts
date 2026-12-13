import { ES_POSTCODE, formatPhoneEs, toE164Es } from "../phone-es";
import { ES_ID_SCHEME, ES_RESES_ID_SCHEME, isValidEsResesId, isValidEsSourceId } from "../slugs";
import {
	ES_DEFAULT_PROFESSIONS,
	ES_PROFESSIONS,
	esListingSlugFor,
	isEsListingSlug,
} from "../taxonomy/es";
import type { CountryAdapter } from "./types";

/**
 * The year of the IGN's administrative units and population entities in use, as the IGN's
 * licence asks for it ("Obra derivada de <producto> <fecha> CC-BY 4.0 ign.es").
 */
const IGN_YEAR = 2025;

/**
 * The Generalitat de Catalunya's datasets name no licence of their own: their metadata says "See
 * Terms of Use" and links to the Generalitat's licences page, which describes its open licence
 * (Llicència oberta d'ús d'informació – Catalunya: the source and the date of the last update, no
 * sub-licensing) and warns that it is not the only one in use. Recorded as not stated, under
 * review (#374); the credit is the one that page asks for, with the date of the data.
 */
const CATALAN_LICENCE =
	"Licencia no indicada en el conjunto de datos (remite a las condiciones de uso de la Generalitat de Catalunya): en revisión";
const CATALAN_TERMS_URL =
	"https://administraciodigital.gencat.cat/ca/dades/dades-obertes/informacio-practica/llicencies/";

/**
 * The seventeen autonomous communities and two autonomous cities, by their INE code: the code
 * REGCESS prints (`Código Comunidad Autónoma`) and the IGN's `nationalcode` carries.
 */
export const ES_COMMUNITIES: Readonly<Record<string, string>> = {
	"01": "Andalucía",
	"02": "Aragón",
	"03": "Principado de Asturias",
	"04": "Illes Balears",
	"05": "Canarias",
	"06": "Cantabria",
	"07": "Castilla y León",
	"08": "Castilla-La Mancha",
	"09": "Cataluña/Catalunya",
	"10": "Comunitat Valenciana",
	"11": "Extremadura",
	"12": "Galicia",
	"13": "Comunidad de Madrid",
	"14": "Región de Murcia",
	"15": "Comunidad Foral de Navarra",
	"16": "País Vasco/Euskadi",
	"17": "La Rioja",
	"18": "Ceuta",
	"19": "Melilla",
};

/**
 * The autonomous community of each of the 52 provinces, by INE province code (the first two
 * digits of a municipality's INE code and of a postcode).
 */
export const ES_PROVINCE_COMMUNITIES: Readonly<Record<string, string>> = {
	"01": "16",
	"02": "08",
	"03": "10",
	"04": "01",
	"05": "07",
	"06": "11",
	"07": "04",
	"08": "09",
	"09": "07",
	"10": "11",
	"11": "01",
	"12": "10",
	"13": "08",
	"14": "01",
	"15": "12",
	"16": "08",
	"17": "09",
	"18": "01",
	"19": "08",
	"20": "16",
	"21": "01",
	"22": "02",
	"23": "01",
	"24": "07",
	"25": "09",
	"26": "17",
	"27": "12",
	"28": "13",
	"29": "01",
	"30": "14",
	"31": "15",
	"32": "12",
	"33": "03",
	"34": "07",
	"35": "05",
	"36": "12",
	"37": "07",
	"38": "05",
	"39": "06",
	"40": "07",
	"41": "01",
	"42": "07",
	"43": "09",
	"44": "02",
	"45": "08",
	"46": "10",
	"47": "07",
	"48": "16",
	"49": "07",
	"50": "02",
	"51": "18",
	"52": "19",
};

/** The Canary Islands' provinces (Las Palmas, Santa Cruz de Tenerife): one hour behind the mainland. */
const CANARY_PROVINCES: ReadonlySet<string> = new Set(["35", "38"]);

/**
 * Spain has two time zones: the Canary Islands (`Atlantic/Canary`) and everywhere else
 * (`Europe/Madrid`). A region code is a province (`35`) or an autonomous community (`C05`);
 * any other one is an error, never a guess.
 */
function timeZoneOfRegion(code: string): string {
	if (/^C\d{2}$/.test(code)) {
		if (!ES_COMMUNITIES[code.slice(1)]) throw new RangeError(`Unknown Spanish region "${code}"`);
		return code === "C05" ? "Atlantic/Canary" : "Europe/Madrid";
	}
	if (!ES_PROVINCE_COMMUNITIES[code]) throw new RangeError(`Unknown Spanish province "${code}"`);
	return CANARY_PROVINCES.has(code) ? "Atlantic/Canary" : "Europe/Madrid";
}

/**
 * Spain, opened from the General Register of health centres, services and establishments
 * (REGCESS) published monthly by the Ministerio de Sanidad (docs/adr/0002-multi-country.md,
 * "Spain"): hospitals, the public network's health centres and local surgeries, doctors'
 * practices by specialty, the other health professions' practices, polyclinics, dental clinics
 * and pharmacies, placed in the IGN's autonomous communities, provinces and municipalities by
 * their INE code. The register publishes no coordinates: a centre is located at the point a
 * regional open list gives it (Madrid, Castilla y León, Navarra, Catalonia, joined on the
 * register's codes), else at its address's entrance in CartoCiudad (IGN), else at its
 * municipality's main population centre. The Ministry's legal notice allows reuse, commercial or not, with
 * the source and its date and without distorting the data (Ley 37/2007). A page is a centre,
 * under its registered name (a sole trader's practice or pharmacy carries their name, LOPDGDD
 * art. 19.3, and an objection removes the page); e-mail, fax and the authorisation dates are
 * never stored. No booking and no e-identity claim: a centre claims its page with documents
 * checked by an administrator.
 *
 * Catalonia's care homes for older people, which REGCESS does not hold, come from the
 * Generalitat's register of social services (RESES, #374), located by its directory of
 * facilities. The Generalitat's datasets state no licence of their own ("See Terms of Use", a
 * link to its licences page): recorded as not stated, under review.
 */
export const spain: CountryAdapter = {
	code: "ES",
	segment: "es",
	defaultLocale: "es",
	defaultTimeZone: "Europe/Madrid",
	timeZones: ["Europe/Madrid", "Atlantic/Canary"],
	timeZoneOf: timeZoneOfRegion,
	registries: [
		{
			id: "es-regcess",
			name: "REGCESS: Registro General de centros, servicios y establecimientos sanitarios",
			publisher: "Ministerio de Sanidad",
			url: "https://regcess.mscbs.es/regcessWeb/",
			licence:
				"Reutilización autorizada (Ley 37/2007 y aviso legal del Ministerio de Sanidad), citando la fuente y la fecha de actualización",
			licenceUrl: "https://www.sanidad.gob.es/avisoLegal/home.htm",
			attribution: "Fuente: Ministerio de Sanidad, REGCESS",
			provides: ["practitioners", "activities"],
		},
		{
			id: "es-ign",
			name: "Unidades administrativas e IGR Poblaciones (API Features del IGN)",
			publisher: "Instituto Geográfico Nacional (IGN), CNIG",
			url: "https://api-features.ign.es/",
			licence: "CC BY 4.0 (Orden FOM/2807/2015)",
			licenceUrl: "https://www.ign.es/resources/licencia/Condiciones_licenciaUso_IGN.pdf",
			attribution: `Obra derivada de Líneas Límite Municipales e IGR Poblaciones ${IGN_YEAR} CC-BY 4.0 ign.es`,
			provides: ["places"],
		},
		// The points of the centres (#329): regional lists joined on the register's codes, then
		// CartoCiudad's entrances of their addresses.
		{
			id: "es-madrid-centros",
			name: "Centros, servicios y establecimientos sanitarios",
			publisher: "Comunidad de Madrid, Consejería de Sanidad",
			url: "https://datos.comunidad.madrid/dataset/centros_servicios_establecimientos_sanitarios",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/legalcode.es",
			attribution:
				"Fuente: Comunidad de Madrid, Centros, servicios y establecimientos sanitarios, CC BY 4.0",
			provides: ["places"],
		},
		{
			id: "es-madrid-farmacias",
			name: "Oficinas de farmacia",
			publisher: "Comunidad de Madrid, Consejería de Sanidad",
			url: "https://datos.comunidad.madrid/dataset/oficinas_farmacia",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/legalcode.es",
			attribution: "Fuente: Comunidad de Madrid, Oficinas de farmacia, CC BY 4.0",
			provides: ["places"],
		},
		{
			id: "es-cyl-centros",
			name: "Registro de centros sanitarios de Castilla y León",
			publisher: "Junta de Castilla y León",
			url: "https://analisis.datosabiertos.jcyl.es/explore/dataset/registro-de-centros-sanitarios-de-castilla-y-leon/",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/deed.es_ES",
			attribution:
				"Fuente: Junta de Castilla y León, Registro de centros sanitarios de Castilla y León, CC BY 4.0",
			provides: ["places"],
		},
		{
			id: "es-navarra-farmacias",
			name: "Farmacias (SITNA, Dotaciones)",
			publisher: "Gobierno de Navarra",
			url: "https://datosabiertos.navarra.es/dataset/spasitnadotaci_sym_farmacias-xml",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
			attribution: "Fuente: Gobierno de Navarra, SITNA, Farmacias, CC BY 4.0",
			provides: ["places"],
		},
		{
			// The Generalitat's lists (CATALAN_LICENCE): the source as its licences page words it and
			// the date of the data; these points and phones are never exported under another licence.
			id: "es-cat-farmacies",
			name: "Establiments sanitaris autoritzats a Catalunya (farmàcies)",
			publisher: "Generalitat de Catalunya, Departament de Salut",
			url: "https://analisi.transparenciacatalunya.cat/d/nrmq-ytje",
			licence: CATALAN_LICENCE,
			licenceUrl: CATALAN_TERMS_URL,
			attribution: "Generalitat de Catalunya. Departament de Salut",
			provides: ["places"],
		},
		{
			id: "es-cat-dentals",
			name: "Clíniques dentals autoritzades a Catalunya",
			publisher: "Generalitat de Catalunya, Departament de Salut",
			url: "https://analisi.transparenciacatalunya.cat/d/67jd-4x4g",
			licence: CATALAN_LICENCE,
			licenceUrl: CATALAN_TERMS_URL,
			attribution: "Generalitat de Catalunya. Departament de Salut",
			provides: ["places"],
		},
		// Catalonia's care homes for older people (#374): the register of social services, and the
		// directory of facilities that locates them.
		{
			id: "es-cat-reses",
			name: "Registre d'entitats, serveis i establiments socials (residències per a gent gran)",
			publisher: "Generalitat de Catalunya, Departament de Drets Socials i Inclusió",
			url: "https://analisi.transparenciacatalunya.cat/d/ivft-vegh",
			licence: CATALAN_LICENCE,
			licenceUrl: CATALAN_TERMS_URL,
			attribution: "Generalitat de Catalunya. Departament de Drets Socials i Inclusió",
			provides: ["practitioners", "activities"],
		},
		{
			id: "es-cat-equipaments",
			name: "Equipaments de Catalunya (residències per a gent gran)",
			publisher:
				"Generalitat de Catalunya, Direcció General de Serveis Digitals i Experiència Ciutadana",
			url: "https://analisi.transparenciacatalunya.cat/d/8gmd-gz7i",
			licence: CATALAN_LICENCE,
			licenceUrl: CATALAN_TERMS_URL,
			attribution:
				"Generalitat de Catalunya. Departament de la Presidència. Direcció General de Serveis Digitals i Experiència Ciutadana",
			provides: ["places"],
		},
		{
			id: "es-cartociudad",
			name: "CartoCiudad (geocodificador)",
			publisher: "Instituto Geográfico Nacional (IGN), CNIG",
			url: "https://www.cartociudad.es/",
			licence: "CC BY 4.0",
			licenceUrl: "https://www.cartociudad.es/web/portal/faq",
			attribution: "CC BY 4.0 www.scne.es/productos.html#CartoCiudad",
			provides: ["places"],
		},
		// The rotas of pharmacies on duty (`etl:duty`, every hour): no page of their own, the slots
		// of `directory.pharmacy_duty`, each with the hours it gives. Kept current: no `asOf`.
		{
			id: "es-madrid-guardias",
			name: "Farmacias de guardia",
			publisher: "Ayuntamiento de Madrid (datos del Colegio Oficial de Farmacéuticos de Madrid)",
			url: "https://datos.madrid.es/dataset/214440-0-farmacias-guardia",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/legalcode.es",
			attribution:
				"Fuente: Ayuntamiento de Madrid, Farmacias de guardia (Colegio Oficial de Farmacéuticos de Madrid), CC BY 4.0; con cambios de Apercura",
			provides: ["duty"],
		},
		{
			id: "es-navarra-guardias",
			name: "Farmacias de guardia",
			publisher: "Gobierno de Navarra, Departamento de Salud",
			url: "https://datosabiertos.navarra.es/dataset/farmacias-de-guardia",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
			attribution:
				"Fuente: Gobierno de Navarra, Farmacias de guardia, CC BY 4.0; con cambios de Apercura",
			provides: ["duty"],
		},
		{
			id: "es-castellon-guardias",
			name: "Ubicación y disponibilidad de las farmacias de guardia en la provincia de Castellón",
			publisher:
				"Diputación Provincial de Castelló/Castellón (datos del Ilustre Colegio Oficial de Farmacéuticos de Castellón)",
			url: "https://datosabiertos.dipcas.es/explore/assets/ubicacion-y-disponibilidad-de-las-farmacias-de-guardia-en-la-provincia-de-castel/",
			licence: "CC BY 4.0",
			licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
			attribution:
				"Fuente: Diputación de Castellón, datos facilitados por el Ilustre Colegio Oficial de Farmacéuticos de Castellón (ICOFCS), CC BY 4.0; con cambios de Apercura",
			provides: ["duty"],
		},
		{
			// The city's general conditions of reuse (legal notice): commercial and non-commercial
			// reuse, citing the origin of the data in the words they give.
			id: "es-zaragoza-guardias",
			name: "Farmacias de guardia (API de la sede electrónica)",
			publisher: "Ayuntamiento de Zaragoza",
			url: "https://www.zaragoza.es/docs-api_sede/",
			licence:
				"Reutilización autorizada (condiciones generales de reutilización del Ayuntamiento de Zaragoza), citando el origen de los datos",
			licenceUrl: "https://www.zaragoza.es/sede/portal/aviso-legal",
			attribution: "Origen de los datos: Ayuntamiento de Zaragoza",
			provides: ["duty"],
		},
	],
	practitionerIds: [
		{
			id: ES_ID_SCHEME,
			name: "REGCESS normalised centre code (CCN)",
			issuer: "Ministerio de Sanidad, REGCESS",
			isValid: isValidEsSourceId,
		},
		{
			id: ES_RESES_ID_SCHEME,
			name: "RESES service number (Catalonia's care homes)",
			issuer: "Generalitat de Catalunya, Departament de Drets Socials i Inclusió, RESES",
			isValid: isValidEsResesId,
		},
	],
	taxonomy: {
		professions: ES_PROFESSIONS,
		defaultProfessions: ES_DEFAULT_PROFESSIONS,
		listingSlugFor: esListingSlugFor,
		isListingSlug: isEsListingSlug,
	},
	phone: { callingCodes: ["34"], toE164: (raw) => toE164Es(raw), format: formatPhoneEs },
	address: {
		postcode: ES_POSTCODE,
		// A Spanish address: the street and number, then the postcode and the town (`03110 Mutxamel`).
		lines: ({ street, postcode, city }) =>
			[street, [postcode, city].filter(Boolean).join(" ")].filter((line): line is string =>
				Boolean(line),
			),
	},
	legalPages: [
		{
			id: "legal-notice",
			pathname: "/mentions-legales",
			basis:
				"Ley 34/2002, de servicios de la sociedad de la información y de comercio electrónico (LSSI), artículo 10",
		},
		{
			id: "privacy",
			pathname: "/confidentialite",
			basis:
				"GDPR articles 13, 14 and 21; Ley Orgánica 3/2018 de Protección de Datos Personales y garantía de los derechos digitales (LOPDGDD)",
		},
		{ id: "terms", pathname: "/conditions", basis: "Terms of use of the service" },
		{
			id: "accessibility",
			pathname: "/accessibilite",
			basis: "Voluntary statement: Real Decreto 1112/2018 binds public sector bodies",
		},
	],
	healthDataHosting: {
		regime: "GDPR and LOPDGDD",
		basis:
			"No hosting certification: GDPR and Ley Orgánica 3/2018 (LOPDGDD); Ley 41/2002 governs the clinical records providers keep",
		url: "https://www.boe.es/eli/es/lo/2018/12/05/3/con",
	},
	features: { directory: true, booking: false, eIdentityClaim: false },
};

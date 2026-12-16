/**
 * What the API for professionals' software may serve, by country and source: the sources whose
 * licence, as our documents record it, allows reuse by a paid service, with the reference read.
 * Closed by default: a source, a register or a country missing here is never served, whatever the
 * website shows. A new import therefore changes nothing to the API until someone adds it here
 * after reading its licence (docs/pro-api.md, "Licences").
 *
 * Left out on purpose:
 * - Estonia: the Health Board's register is under CC BY-NC-SA 3.0, non commercial;
 * - Ireland: the PSI's and HIQA's re-use conditions restrict what a product may be used for;
 * - Catalonia's lists: no licence of their own. Their phones and points are mixed with the
 *   Ministry's centres, so Spain's directory is closed and only its rotas are served;
 * - Slovenia: the doctors' places come from a list without a stated licence;
 * - Germany, Malta and Iceland: pages built from OpenStreetMap (ODbL, share alike);
 * - Poland: its credit must carry two dates worded by the register's own condition;
 * - the other markets: our documents do not settle paid reuse for every source of a page.
 */
import { COUNTRY_ADAPTERS } from "../country";
import type { CountryCode } from "../country/types";
import { DUTY_MARKETS } from "../duty/markets";
import { FR_FINESS_SCHEME } from "../taxonomy/fr-establishments";

/** Who a register lists: named people, or places (a pharmacy, a clinic, a practice). */
export type ApiRegisterKind = "practitioner" | "establishment";

export type ApiSourceRule = {
	/** Whether the licence allows a paid service to reuse the data. */
	readonly paidReuse: boolean;
	/** The document of this repository the decision was read in. */
	readonly reference: string;
};

export type ApiRegister = {
	readonly kind: ApiRegisterKind;
	/** Every source a page of the register may be built from (`RegistrySource.id`). */
	readonly sources: readonly string[];
};

export type ApiMarket = {
	readonly sources: Readonly<Record<string, ApiSourceRule>>;
	/** The registers of the directory served, by `practitioners.id_scheme`. */
	readonly registers: Readonly<Record<string, ApiRegister>>;
	/** The sources of the places' names and codes; empty when the places are not served. */
	readonly places: readonly string[];
};

/** What an answer prints of a source: who to credit, and under which licence. */
export type ApiCredit = {
	readonly id: string;
	readonly name: string;
	readonly publisher: string;
	readonly url: string;
	readonly licence: string;
	readonly licenceUrl: string | null;
	/** The credit to print, word for word where the publisher gives one. */
	readonly attribution: string;
	/** The age of the content, where its publisher dates it and it is not kept current. */
	readonly asOf: string | null;
};

const allowed = (reference: string, ids: readonly string[]): Record<string, ApiSourceRule> =>
	Object.fromEntries(ids.map((id) => [id, { paidReuse: true, reference }]));

const refused = (reference: string, ids: readonly string[]): Record<string, ApiSourceRule> =>
	Object.fromEntries(ids.map((id) => [id, { paidReuse: false, reference }]));

const register = (kind: ApiRegisterKind, ...sources: string[]): ApiRegister => ({ kind, sources });

/** The British lists: each scheme is its source in capitals (`GB-ODS-GP`, `gb-ods-gp`). */
const GB_LISTS = [
	"gb-ods-gp",
	"gb-ods-dent",
	"gb-ods-pharm",
	"gb-phs-gp",
	"gb-phs-dent",
	"gb-phs-pharm",
	"gb-bso-gp",
	"gb-bso-dent",
	"gb-ods-opt",
	"gb-ods-care",
	"gb-cqc",
	"gb-ci",
	"gb-phs-hosp",
	"gb-rqia",
	"gb-bso-opt",
	"gb-bso-pharm",
] as const;
const GB_PLACES = ["gb-postcodes", "gb-towns", "gb-local-authorities", "gb-ni-towns"] as const;

export const API_MARKETS: Readonly<Partial<Record<CountryCode, ApiMarket>>> = {
	// Licence Ouverte 2.0 for every source, the coordinates' included: the source and its date.
	FR: {
		sources: allowed("docs/data-import.md#sources", [
			"annuaire-sante",
			"finess",
			"ameli",
			"geo-api",
		]),
		registers: {
			RPPS: register("practitioner", "annuaire-sante", "finess", "ameli"),
			[FR_FINESS_SCHEME]: register("establishment", "finess", "ameli"),
		},
		places: ["geo-api"],
	},
	AT: {
		sources: allowed("docs/data-import.md#austria (CC BY 4.0)", [
			"at-wien",
			"at-stmk",
			"at-sbg",
			"at-sbg-zahn",
			"at-places",
			"geonames",
		]),
		registers: {
			"AT-WIEN": register("practitioner", "at-wien"),
			"AT-STMK": register("practitioner", "at-stmk"),
			"AT-SBG": register("practitioner", "at-sbg"),
			"AT-SBGZ": register("practitioner", "at-sbg-zahn"),
		},
		places: ["at-places", "geonames"],
	},
	GB: {
		sources: allowed("docs/data-import.md#united-kingdom (Open Government Licence v3.0)", [
			...GB_LISTS,
			...GB_PLACES,
		]),
		registers: Object.fromEntries(
			GB_LISTS.map((id) => [id.toUpperCase(), register("establishment", id, "gb-postcodes")]),
		),
		places: GB_PLACES,
	},
	CZ: {
		sources: allowed("docs/data-import.md#czechia (CC BY 4.0)", ["cz-nrpzs", "cz-ruian"]),
		registers: { "CZ-NRPZS": register("establishment", "cz-nrpzs") },
		places: ["cz-ruian"],
	},
	IT: {
		sources: {
			...allowed("docs/data-import.md#italy (IODL 2.0, CC BY 4.0, CC0 1.0)", [
				"it-farmacie",
				"it-parafarmacie",
				"it-posti-letto",
				"it-piemonte-strutture",
				"it-piemonte-residenze",
				"it-bolzano",
				"it-trento",
				"it-lombardia-ricoveri",
				"it-toscana-farmacie",
				"it-calabria",
				"it-istat",
				"geonames",
			]),
			...allowed("docs/data-import.md#on-duty-pharmacies-every-market (IODL 2.0, CC BY 4.0)", [
				"it-fvg-farmacie-turno",
				"it-firenze-turni-farmacie",
			]),
		},
		registers: {
			"IT-FARM": register("establishment", "it-farmacie", "it-toscana-farmacie"),
			"IT-PFARM": register("establishment", "it-parafarmacie"),
			"IT-HSP": register("establishment", "it-posti-letto", "it-lombardia-ricoveri"),
			"IT-PIE-STS": register("establishment", "it-piemonte-strutture"),
			"IT-PIE-UP": register("establishment", "it-piemonte-residenze"),
			"IT-TN": register("establishment", "it-trento"),
			"IT-BZ": register("establishment", "it-bolzano"),
			"IT-CAL": register("establishment", "it-calabria"),
		},
		places: ["it-istat", "geonames"],
	},
	FI: {
		sources: allowed("docs/data-import.md#finland (CC0 1.0, CC BY 4.0)", [
			"fi-ptv",
			"fi-tilastokeskus",
			"geonames",
		]),
		registers: { "FI-PTV": register("establishment", "fi-ptv") },
		places: ["fi-tilastokeskus", "geonames"],
	},
	LT: {
		sources: allowed("docs/data-import.md#lithuania (CC BY 4.0)", [
			"lt-vaspvt",
			"lt-adresu-registras",
			"geonames",
		]),
		registers: {
			"LT-VASPVT": register("establishment", "lt-vaspvt", "lt-adresu-registras"),
		},
		places: ["lt-adresu-registras", "geonames"],
	},
	CY: {
		sources: {
			...allowed("docs/data-import.md#cyprus (CC BY 4.0)", [
				"cy-farmakeia",
				"cy-nosokomeia",
				"cy-kentra-ygeias",
				"cy-tk",
				"cy-apografi",
				"geonames",
			]),
			...allowed("docs/data-import.md#on-duty-pharmacies-every-market (CC BY 4.0)", [
				"cy-diimereyonta",
			]),
		},
		registers: {
			"CY-FARM": register("establishment", "cy-farmakeia", "cy-tk"),
			"CY-MOH": register("establishment", "cy-nosokomeia", "cy-kentra-ygeias", "cy-tk"),
		},
		places: ["cy-apografi", "cy-tk", "geonames"],
	},
	LV: {
		sources: allowed("docs/data-import.md#latvia (CC0 1.0, CC BY 4.0)", [
			"lv-nvd-gp",
			"lv-vkcp",
			"lv-zva",
			"lv-var",
			"geonames",
		]),
		registers: {
			"LV-GP": register("practitioner", "lv-nvd-gp", "lv-vkcp"),
			"LV-SLIM": register("establishment", "lv-vkcp"),
			"LV-APT": register("establishment", "lv-zva"),
		},
		places: ["lv-var", "geonames"],
	},
	SE: {
		sources: allowed("docs/data-import.md#sweden (CC BY 4.0, CC0 1.0)", [
			"se-apotek",
			"se-vgr-vardcentraler",
			"se-scb-granser",
			"geonames",
		]),
		registers: {
			"SE-GLN": register("establishment", "se-apotek"),
			"SE-HSA": register("establishment", "se-vgr-vardcentraler"),
		},
		places: ["se-scb-granser", "geonames"],
	},
	// The rotas only: the directory's pages mix Catalonia's lists in. A rota that gives no phone or
	// street takes them from the pharmacy's page, hence the credits of `DUTY_PAGE_SOURCES`.
	ES: {
		sources: {
			...allowed(
				"docs/data-import.md#on-duty-pharmacies-every-market (CC BY 4.0, reuse authorised)",
				[
					"es-madrid-guardias",
					"es-navarra-guardias",
					"es-castellon-guardias",
					"es-zaragoza-guardias",
				],
			),
			...allowed("docs/data-import.md#spain (Ley 37/2007, CC BY 4.0)", [
				"es-regcess",
				"es-madrid-farmacias",
				"es-navarra-farmacias",
			]),
			...refused("docs/data-import.md#spain (no licence stated)", [
				"es-cat-farmacies",
				"es-cat-dentals",
				"es-cat-reses",
				"es-cat-equipaments",
			]),
		},
		registers: {},
		places: [],
	},
	EE: {
		sources: refused("docs/data-import.md#estonia (CC BY-NC-SA 3.0, non commercial)", ["ee-medre"]),
		registers: {},
		places: [],
	},
	IE: {
		sources: refused("docs/data-import.md#ireland (conditions on the product's purpose)", [
			"ie-psi",
			"ie-hiqa",
		]),
		registers: {},
		places: [],
	},
};

/** The sources a rota's missing phone or street may come from, by rota. */
const DUTY_PAGE_SOURCES: Readonly<Record<string, readonly string[]>> = {
	"cy-diimereyonta": ["cy-farmakeia"],
	"es-madrid-guardias": ["es-regcess", "es-madrid-farmacias"],
	"es-navarra-guardias": ["es-regcess", "es-navarra-farmacias"],
	"es-castellon-guardias": ["es-regcess"],
	"es-zaragoza-guardias": ["es-regcess"],
	"it-fvg-farmacie-turno": ["it-farmacie"],
	"it-firenze-turni-farmacie": ["it-farmacie", "it-toscana-farmacie"],
};

/** Credits of France's places, which its data page names but its adapter does not list. */
const OWN_CREDITS: Readonly<Record<string, ApiCredit>> = {
	"geo-api": {
		id: "geo-api",
		name: "API Géo",
		publisher: "Direction interministérielle du numérique",
		url: "https://geo.api.gouv.fr",
		licence: "Licence Ouverte 2.0 (Etalab)",
		licenceUrl: null,
		attribution: "API Géo (geo.api.gouv.fr), Licence Ouverte 2.0",
		asOf: null,
	},
};

/** Whether the list allows a paid service to reuse a source. False for whatever it does not name. */
export function paidReuseAllowed(
	country: string,
	source: string,
	markets: Readonly<Partial<Record<string, ApiMarket>>> = API_MARKETS,
): boolean {
	const rules = markets[country]?.sources;
	return rules !== undefined && Object.hasOwn(rules, source) && rules[source]?.paidReuse === true;
}

/**
 * The registers of a country served for a kind, by id scheme: only those whose every source is
 * allowed, so one refused source closes the register it feeds.
 */
export function apiRegisters(
	country: string,
	kind: ApiRegisterKind,
	markets: Readonly<Partial<Record<string, ApiMarket>>> = API_MARKETS,
): Record<string, ApiRegister> {
	const registers = markets[country]?.registers ?? {};
	return Object.fromEntries(
		Object.entries(registers).filter(
			([, entry]) =>
				entry.kind === kind &&
				entry.sources.length > 0 &&
				entry.sources.every((source) => paidReuseAllowed(country, source, markets)),
		),
	);
}

/** The sources of a country's places, or none when one of them is not allowed. */
export function apiPlaceSources(country: string): readonly string[] {
	const sources = API_MARKETS[country as CountryCode]?.places ?? [];
	return sources.every((source) => paidReuseAllowed(country, source)) ? sources : [];
}

/** The rotas of a country served: allowed themselves, and the pages that complete them too. */
export function apiDutySources(country: string): readonly string[] {
	return (DUTY_MARKETS[country]?.sources ?? []).filter((source) =>
		[source, ...(DUTY_PAGE_SOURCES[source] ?? [])].every((id) => paidReuseAllowed(country, id)),
	);
}

/** Every source to credit for rotas: their own, and the pages' that complete them. */
export function dutyCreditSources(rotas: readonly string[]): string[] {
	return [...new Set(rotas.flatMap((source) => [source, ...(DUTY_PAGE_SOURCES[source] ?? [])]))];
}

const servedBy = (serves: (country: CountryCode) => boolean): CountryCode[] =>
	(Object.keys(API_MARKETS) as CountryCode[]).filter(serves);

/** The countries each part of the API answers for. */
export const API_COUNTRIES = {
	practitioners: servedBy((code) => Object.keys(apiRegisters(code, "practitioner")).length > 0),
	establishments: servedBy((code) => Object.keys(apiRegisters(code, "establishment")).length > 0),
	duty: servedBy((code) => apiDutySources(code).length > 0),
	places: servedBy((code) => apiPlaceSources(code).length > 0),
} as const;

/** The credit of an allowed source; throws for one the list does not allow. */
export function apiCredit(country: string, source: string): ApiCredit {
	if (!paidReuseAllowed(country, source)) {
		throw new RangeError(`The API may not serve ${source} (${country})`);
	}
	const own = OWN_CREDITS[source];
	if (own) return own;
	const found = COUNTRY_ADAPTERS[country as CountryCode]?.registries.find(
		(registry) => registry.id === source,
	);
	if (!found) throw new RangeError(`Unknown source ${source} (${country})`);
	return {
		id: found.id,
		name: found.name,
		publisher: found.publisher,
		url: found.url,
		licence: found.licence,
		licenceUrl: found.licenceUrl ?? null,
		attribution: found.attribution ?? `${found.name}, ${found.publisher}, ${found.licence}`,
		asOf: typeof found.asOf === "object" ? found.asOf.edition : (found.asOf ?? null),
	};
}

import { type DutyMarketInfo, source } from "./channels";

/*
 * France. Every pharmacy takes part in the duty service ("service de garde et d'urgence"), by
 * rota in each département. The town hall gives the list of the pharmacies on duty
 * (service-public.gouv.fr); 3237 (RésoGardes), the pharmacists' unions' own private service, covers
 * most départements but not all: the regional health agencies (ARS) confirm it for Auvergne-Rhône-
 * Alpes's six départements and Nouvelle-Aquitaine's but Charente and Deux-Sèvres; Île-de-France has
 * MonPharmacien, six départements of Auvergne-Rhône-Alpes Servigardes. Elsewhere 3237's coverage
 * is for the reader to check on 3237.fr.
 */

const SERVICE_PUBLIC = source(
	"https://www.service-public.gouv.fr/particuliers/vosdroits/F33954",
	"Service-Public.fr",
);
const ARS_ARA = source(
	"https://www.auvergne-rhone-alpes.ars.sante.fr/trouver-une-pharmacie-de-garde-pres-de-chez-moi",
	"Agence régionale de santé Auvergne-Rhône-Alpes",
);
const ARS_NA = source(
	"https://www.nouvelle-aquitaine.ars.sante.fr/pharmacies-de-garde-de-nuits-dimanches-et-jours-feries",
	"Agence régionale de santé Nouvelle-Aquitaine",
);
const ARS_IDF = source(
	"https://www.iledefrance.ars.sante.fr/trouver-la-pharmacie-de-garde-la-plus-proche-monpharmacien",
	"Agence régionale de santé Île-de-France",
);
const ARS_GUADELOUPE = source(
	"https://www.guadeloupe.ars.sante.fr/trouvez-une-pharmacie-de-garde",
	"Agence régionale de santé Guadeloupe",
);
const RESOGARDES = source(
	"https://www.3237.fr/public/mobi/mob_presentation.php",
	"3237.fr (RésoGardes)",
);
const AMELI = source(
	"https://www.ameli.fr/pharmacien/exercice-professionnel/remunerations/honoraires-actes-pharmaciens",
	"Assurance Maladie (ameli.fr)",
);

/** Île-de-France's départements. */
const IDF = ["75", "77", "78", "91", "92", "93", "94", "95"];

/** The ARS's monthly rotas of a département 3237 does not cover. */
const arsRota = (id: string) =>
	({ id, kind: "web", key: "arsRota", url: ARS_NA.url, sources: [ARS_NA] }) as const;

export const FR_DUTY_INFO: DutyMarketInfo = {
	country: "FR",
	systemSources: [ARS_NA, ARS_ARA],
	channels: [
		{ id: "fr-mairie", kind: "mairie", key: "mairie", sources: [SERVICE_PUBLIC] },
		{
			id: "fr-3237",
			kind: "phone",
			key: "resogardes",
			number: "3237",
			dial: "3237",
			url: "https://www.3237.fr/",
			checkCoverage: true,
			// The price is the ARS's; the service's own presentation calls it private.
			sources: [ARS_ARA, RESOGARDES],
		},
	],
	areas: [
		{
			id: "ile-de-france",
			departments: IDF,
			replaces: ["fr-3237"],
			channels: [
				{
					id: "fr-monpharmacien",
					kind: "app",
					key: "monPharmacien",
					url: "https://monpharmacien-idf.fr/",
					sources: [ARS_IDF],
				},
			],
		},
		{
			id: "paris",
			departments: ["75"],
			notes: [{ key: "parisNight", sources: [ARS_IDF] }],
		},
		{
			id: "ile-de-france-outside-paris",
			departments: IDF.filter((code) => code !== "75"),
			notes: [{ key: "idfPolice", sources: [ARS_IDF] }],
		},
		{
			id: "auvergne-rhone-alpes-3237",
			departments: ["01", "15", "42", "63", "69", "74"],
			confirms: ["fr-3237"],
		},
		{
			id: "auvergne-rhone-alpes-servigardes",
			departments: ["03", "07", "26", "38", "43", "73"],
			replaces: ["fr-3237"],
			channels: [
				{
					id: "fr-servigardes",
					kind: "phone",
					key: "servigardes",
					number: "0 825 74 20 30",
					dial: "+33825742030",
					sources: [ARS_ARA],
				},
			],
		},
		{
			id: "nouvelle-aquitaine-3237",
			departments: ["17", "19", "23", "24", "33", "40", "47", "64", "86", "87"],
			confirms: ["fr-3237"],
		},
		{
			id: "charente",
			departments: ["16"],
			replaces: ["fr-3237"],
			channels: [arsRota("fr-ars-16")],
			notes: [
				{ key: "notCovered3237", sources: [ARS_NA] },
				{ key: "charenteNight", sources: [ARS_NA] },
			],
		},
		{
			id: "deux-sevres",
			departments: ["79"],
			replaces: ["fr-3237"],
			channels: [arsRota("fr-ars-79")],
			notes: [
				{ key: "notCovered3237", sources: [ARS_NA] },
				{ key: "deuxSevresNight", sources: [ARS_NA] },
			],
		},
		{
			id: "charente-maritime",
			departments: ["17"],
			notes: [{ key: "charenteMaritimeNight", sources: [ARS_NA] }],
		},
		{
			id: "vienne",
			departments: ["86"],
			notes: [{ key: "vienneNight", sources: [ARS_NA] }],
		},
		{
			id: "guadeloupe",
			departments: ["971"],
			replaces: ["fr-3237"],
			channels: [
				{
					id: "fr-ars-guadeloupe-list",
					kind: "web",
					key: "arsGuadeloupe",
					url: ARS_GUADELOUPE.url,
					sources: [ARS_GUADELOUPE],
				},
				{
					id: "fr-ars-guadeloupe-phone",
					kind: "phone",
					key: "arsGuadeloupePhone",
					number: "05 90 80 94 94",
					dial: "+590590809494",
					sources: [ARS_GUADELOUPE],
				},
			],
		},
	],
	notes: [{ key: "fees", sources: [AMELI] }],
	emergency: [
		{ number: "15", dial: "15", label: "medical", sources: [SERVICE_PUBLIC] },
		{ number: "112", dial: "112", label: "emergency", sources: [SERVICE_PUBLIC] },
		{ number: "114", label: "deaf", detail: "deaf", sources: [SERVICE_PUBLIC] },
		{ number: "17", dial: "17", label: "police", sources: [SERVICE_PUBLIC] },
		{ number: "18", dial: "18", label: "fire", sources: [SERVICE_PUBLIC] },
	],
};

import { type DutyChannel, type DutyMarketInfo, type DutySource, source } from "./channels";

/*
 * Belgium. Every pharmacy takes part in the duty rota (Code of ethics of the Ordre des
 * pharmaciens, article 25), which the local professional organisations draw up under the
 * provincial governor's supervision. Duty runs from 19:00 on weekdays, 13:00 on Saturdays and
 * 09:00 on Sundays and public holidays, each until 09:00 the next day. pharmacie.be (French) and
 * apotheek.be (Dutch) find the pharmacy on duty, every pharmacy posts the rota where it can be
 * read from outside, and 0903 99 000 answers by phone (its price is the towns' pages'). Some
 * areas have their own number to call after 22:00, which pharmacie.be and apotheek.be list among
 * others: Belgium has only its market's page, so they are its channels, each under its area's name.
 */

const PHARMACIE_BE = source(
	"https://www.pharmacie.be/Pharmacy/Article/ce-quil-faut-savoir-sur-la-pharmacie-de-garde~1235",
	"pharmacie.be",
);
const APOTHEEK_BE = source(
	"https://www.apotheek.be/Pharmacy/Article/wat-je-moet-weten-over-de-apotheek-van-wacht~1236",
	"apotheek.be",
);
const ORDRE_25 = source(
	"https://ordredespharmaciens.be/code-de-deontologie/article-25",
	"Ordre des pharmaciens",
);
const ORDRE_28 = source(
	"https://ordredespharmaciens.be/code-de-deontologie/article-28",
	"Ordre des pharmaciens",
);
const ORDRE_TABLES = source(
	"https://ordredespharmaciens.be/sites/default/files/uploads/2026-03/2026.01.01-Tableaux-FR.pdf",
	"Ordre des pharmaciens",
);
const INAMI_TARIFFS = source(
	"https://www.riziv.fgov.be/SiteCollectionDocuments/tarif_prestations_pharmaceutiques_20260101.pdf",
	"INAMI-RIZIV",
);
const WAVRE = source("https://www.wavre.be/pharmacie-de-garde", "Ville de Wavre");
const DE_HAAN = source("https://www.dehaan.be/wachtdienst-apotheken", "Gemeente De Haan");
const MENEN = source("https://www.menen.be/wachtdiensten", "Stad Menen");
const BE_112 = source("https://112.be/en/other-emergency-numbers", "112.be");
const HEALTH_1733 = source(
	"https://www.health.belgium.be/fr/themes/sante/aide-medicale-urgente/acteurs-laide-medicale-urgente/besoin-dun-medecin-garde-composez-1733",
	"SPF Santé publique, Sécurité de la Chaîne alimentaire et Environnement",
);

/** The number an area's page gives to learn, after 22:00, which pharmacy is on duty. */
function nightLine(
	slug: string,
	name: string,
	number: string,
	dial: string,
	page: DutySource,
): DutyChannel {
	return {
		id: `be-night-line-${slug}`,
		kind: "phone",
		key: "nightLine",
		name,
		number,
		dial,
		sources: [page],
	};
}

export const BE_DUTY_INFO: DutyMarketInfo = {
	country: "BE",
	systemSources: [ORDRE_25, APOTHEEK_BE],
	channels: [
		{
			id: "be-pharmacie-be",
			kind: "web",
			key: "pharmacieBe",
			url: "https://www.pharmacie.be/",
			urlByLanguage: { fr: "https://www.pharmacie.be/", nl: "https://www.apotheek.be/" },
			sources: [PHARMACIE_BE, APOTHEEK_BE],
		},
		{ id: "be-posted-rota", kind: "notice", key: "postedRota", sources: [PHARMACIE_BE, ORDRE_28] },
		{
			id: "be-0903",
			kind: "phone",
			key: "phone0903",
			number: "0903 99 000",
			dial: "+3290399000",
			sources: [WAVRE, DE_HAAN, MENEN],
		},
		nightLine("charleroi", "Charleroi", "071/33.33.33", "+3271333333", PHARMACIE_BE),
		nightLine("limburg", "Limburg", "078/05.17.33", "+3278051733", APOTHEEK_BE),
		nightLine("waas-en-dender", "Waas en Dender", "03/369.79.99", "+3233697999", APOTHEEK_BE),
		nightLine("mechelen", "Mechelen", "015/33.03.33", "+3215330333", APOTHEEK_BE),
		nightLine("brugge", "Brugge", "050/44.88.44", "+3250448844", APOTHEEK_BE),
	],
	areas: [],
	notes: [
		{ key: "dutyHours", sources: [APOTHEEK_BE] },
		{ key: "hatch", sources: [PHARMACIE_BE, APOTHEEK_BE] },
		{ key: "callAfter22", sources: [PHARMACIE_BE, APOTHEEK_BE] },
		{ key: "surcharge", sources: [PHARMACIE_BE, APOTHEEK_BE, DE_HAAN] },
		{ key: "dutyFee", sources: [INAMI_TARIFFS, ORDRE_TABLES] },
	],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [BE_112, HEALTH_1733] },
		{ number: "101", dial: "101", label: "police", sources: [BE_112] },
		{
			number: "1733",
			dial: "1733",
			label: "outOfHours",
			detail: "doctorOnCall",
			sources: [HEALTH_1733, BE_112],
		},
		{
			number: "+32 2 524 98 89",
			dial: "+3225249889",
			label: "outOfHours",
			detail: "foreignSim",
			sources: [HEALTH_1733],
		},
	],
};

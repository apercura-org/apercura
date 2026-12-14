import { type DutyMarketInfo, source } from "./channels";

/*
 * The Netherlands. Pharmacies do not take turns: outside opening hours, every pharmacist takes
 * part in a regional 24-hour service (the KNMP's guideline on practice), run by a regional duty
 * pharmacy (dienstapotheek) at a higher cost-price tariff. The KNMP's apotheek.nl finds the
 * dienstapotheken, with their phone numbers and hours, which differ: several close at 23:00. The
 * out-of-hours GP service (huisartsenpost) is regional, with no national number.
 */

const KNMP_GUIDELINE = source("https://www.knmp.nl/media/1881", "KNMP");
const APOTHEEK_NL_SEARCH = source(
	"https://www.apotheek.nl/vind-een-apotheek?q=Dienstapotheek",
	"Apotheek.nl (KNMP)",
);
const APOTHEEK_NL_COSTS = source(
	"https://www.apotheek.nl/actueel/kosten-spoedzorg-dienstapotheek",
	"Apotheek.nl (KNMP)",
);
const THUISARTS = source("https://www.thuisarts.nl/spoed-wie-bel-je", "Thuisarts.nl (NHG)");
const RIJKSOVERHEID_112 = source(
	"https://www.rijksoverheid.nl/onderwerpen/alarmnummer-112/vraag-en-antwoord/wanneer-112-bellen",
	"Rijksoverheid",
);
const RIJKSOVERHEID_HAP = source(
	"https://www.rijksoverheid.nl/onderwerpen/eerstelijnszorg/vraag-en-antwoord/huisartsenpost-spoedeisende-hulp",
	"Rijksoverheid",
);

export const NL_DUTY_INFO: DutyMarketInfo = {
	country: "NL",
	systemSources: [KNMP_GUIDELINE, APOTHEEK_NL_COSTS],
	channels: [
		{
			id: "nl-dienstapotheek-search",
			kind: "web",
			key: "dienstapotheek",
			url: APOTHEEK_NL_SEARCH.url,
			sources: [APOTHEEK_NL_SEARCH],
		},
	],
	areas: [],
	notes: [
		{ key: "tariff", sources: [APOTHEEK_NL_COSTS] },
		{ key: "hours", sources: [APOTHEEK_NL_SEARCH] },
		{ key: "huisartsenpost", sources: [RIJKSOVERHEID_HAP, THUISARTS] },
	],
	emergency: [{ number: "112", dial: "112", label: "emergency", sources: [RIJKSOVERHEID_112] }],
};

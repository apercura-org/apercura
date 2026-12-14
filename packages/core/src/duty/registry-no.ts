import { type DutyMarketInfo, source } from "./channels";

/*
 * Norway. There is no national duty rota: pharmacies set their own hours and report them to the
 * Norwegian Medical Products Agency (DMP), and a pharmacy's licence may require it to keep
 * special hours or act as a duty pharmacy (vaktapotek). No official list of those pharmacies, nor
 * a finder of the open ones, could be found: the official channel is the municipal out-of-hours
 * medical service (legevakt), on 116 117, open around the clock in every municipality.
 */

const APOTEKLOVEN = source("https://lovdata.no/dokument/NL/lov/2000-06-02-39", "Lovdata");
const DMP_DRIFTSSTOTTE = source(
	"https://www.dmp.no/contentassets/5a339cf074e54c6ab00ee36be036bf67/driftsstotte-for-apotek---veileder-2026.pdf",
	"Direktoratet for medisinske produkter (DMP)",
);
const DMP_HOURS = source(
	"https://www.dmp.no/tilvirkning-import-og-salg/apotekdrift/melding-om-apoteka-sine-opningstider",
	"Direktoratet for medisinske produkter (DMP)",
);
const HELSENORGE = source("https://www.helsenorge.no/legevakt/", "Helsenorge");
const NKOM = source(
	"https://nkom.no/telefoni-og-telefonnummer/informasjon-om-telefoni-for-sluttbruker/n%C3%B8dnummer-og-n%C3%B8danrop",
	"Nasjonal kommunikasjonsmyndighet (Nkom)",
);

export const NO_DUTY_INFO: DutyMarketInfo = {
	country: "NO",
	systemSources: [APOTEKLOVEN, DMP_DRIFTSSTOTTE, DMP_HOURS],
	channels: [
		{
			id: "no-legevakt",
			kind: "phone",
			key: "legevakt",
			number: "116 117",
			dial: "116117",
			url: HELSENORGE.url,
			sources: [HELSENORGE],
		},
	],
	areas: [],
	notes: [{ key: "legevaktFee", sources: [HELSENORGE] }],
	emergency: [
		{ number: "113", dial: "113", label: "medical", sources: [HELSENORGE, NKOM] },
		{ number: "116 117", dial: "116117", label: "outOfHours", sources: [HELSENORGE] },
		{ number: "112", dial: "112", label: "police", sources: [NKOM] },
		{ number: "110", dial: "110", label: "fire", sources: [NKOM] },
	],
};

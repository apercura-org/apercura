import { type DutyArea, type DutyMarketInfo, source } from "./channels";

/*
 * Germany. Pharmacies are on duty in turn (Nacht- und Notdienst): the Apothekenfinder 22 8 33 of
 * the pharmacists' federation answers from any mobile and, free, from a landline, and aponet.de
 * searches the Bundesapothekerkammer's data; each Land's chamber also runs its own search. The
 * Land is the Kreis code's first two digits (North Rhine-Westphalia has two chambers: Nordrhein
 * for the Regierungsbezirke Düsseldorf and Köln, Westfalen-Lippe for Münster, Detmold and
 * Arnsberg). The hour a duty changes differs by Land and changes over time: never printed.
 */

const LAK_BRANDENBURG = source(
	"https://www.lakbb.de/notdienst/",
	"Landesapothekerkammer Brandenburg",
);
const AK_NIEDERSACHSEN = source(
	"https://www.apothekerkammer-niedersachsen.de/apotheke/notdienst/uebersicht/",
	"Apothekerkammer Niedersachsen",
);
const APONET = source("https://www.aponet.de/apotheke/notdienstsuche", "aponet.de");
const APBETRO = source(
	"https://www.gesetze-im-internet.de/apobetro_1987/__23.html",
	"Bundesministerium der Justiz (gesetze-im-internet.de)",
);
const AMPREISV = source(
	"https://www.gesetze-im-internet.de/ampreisv/__6.html",
	"Bundesministerium der Justiz (gesetze-im-internet.de)",
);
const KBV_116117 = source(
	"https://www.116117.de/de/index.php",
	"Kassenärztliche Bundesvereinigung (116117.de)",
);

/** A Land's chamber and its search of the pharmacies on duty, as the chamber's page is. */
function chamber(id: string, prefixes: readonly string[], name: string, url: string): DutyArea {
	return {
		id,
		prefixes,
		channels: [
			{
				id: `de-chamber-${id}`,
				kind: "web",
				key: "chamber",
				name,
				url,
				sources: [source(url, name)],
			},
		],
	};
}

export const DE_DUTY_INFO: DutyMarketInfo = {
	country: "DE",
	systemSources: [APBETRO],
	channels: [
		{
			id: "de-22833-mobile",
			kind: "phone",
			key: "mobile",
			number: "22 8 33",
			dial: "22833",
			sources: [LAK_BRANDENBURG, AK_NIEDERSACHSEN],
		},
		{
			id: "de-22833-landline",
			kind: "phone",
			key: "landline",
			number: "0800 00 22 8 33",
			dial: "08000022833",
			sources: [LAK_BRANDENBURG, AK_NIEDERSACHSEN],
		},
		{
			id: "de-22833-sms",
			kind: "sms",
			key: "sms",
			number: "22 8 33",
			dial: "22833",
			sources: [AK_NIEDERSACHSEN, LAK_BRANDENBURG],
		},
		{ id: "de-aponet", kind: "web", key: "aponet", url: APONET.url, sources: [APONET] },
	],
	areas: [
		chamber(
			"baden-wuerttemberg",
			["08"],
			"Landesapothekerkammer Baden-Württemberg",
			"https://www.lak-bw.de/notdienstportal",
		),
		chamber("bayern", ["09"], "Bayerische Landesapothekerkammer", "https://www.blak.de/notdienst"),
		chamber(
			"berlin",
			["11"],
			"Apothekerkammer Berlin",
			"https://www.akberlin.de/patientinnen/notdienstfinder",
		),
		chamber("brandenburg", ["12"], "Landesapothekerkammer Brandenburg", LAK_BRANDENBURG.url),
		chamber(
			"bremen",
			["04"],
			"Apothekerkammer Bremen",
			"https://www.apothekerkammer-bremen.de/Service-Notdienste.html",
		),
		chamber(
			"hamburg",
			["02"],
			"Apothekerkammer Hamburg",
			"https://notdienst.apothekerkammer-hamburg.de/",
		),
		chamber(
			"hessen",
			["06"],
			"Landesapothekerkammer Hessen",
			"https://www.apothekerkammer.de/notdienst",
		),
		chamber(
			"mecklenburg-vorpommern",
			["13"],
			"Apothekerkammer Mecklenburg-Vorpommern",
			"https://akmv.de/notdienst/",
		),
		chamber("niedersachsen", ["03"], "Apothekerkammer Niedersachsen", AK_NIEDERSACHSEN.url),
		chamber(
			"nordrhein",
			["051", "053"],
			"Apothekerkammer Nordrhein",
			"https://www.aknr.de/notdienst/suche",
		),
		chamber(
			"westfalen-lippe",
			["055", "057", "059"],
			"Apothekerkammer Westfalen-Lippe",
			"https://www.akwl.de/apothekennotdienst/",
		),
		chamber(
			"rheinland-pfalz",
			["07"],
			"Landesapothekerkammer Rheinland-Pfalz",
			"https://www.lak-rlp.de/notdienstportal",
		),
		chamber(
			"saarland",
			["10"],
			"Apothekerkammer des Saarlandes",
			"https://apothekennotdienste-saarland.de/",
		),
		chamber(
			"schleswig-holstein",
			["01"],
			"Apothekerkammer Schleswig-Holstein",
			"https://www.aksh-service.de/notdienst_kalender.php?id=12",
		),
		chamber(
			"thueringen",
			["16"],
			"Landesapothekerkammer Thüringen",
			"https://www.lakt.de/notdienstsuche",
		),
	],
	notes: [{ key: "fee", sources: [AMPREISV] }],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [KBV_116117] },
		{ number: "116 117", dial: "116117", label: "outOfHours", sources: [KBV_116117] },
	],
};

/*
 * Austria. The district authority orders the duty rota by ordinance; 1450, the health line,
 * says which pharmacy is open (the chamber merged its former 1455 into it in 2022), and the
 * chamber's search and app find the nearest one on duty. Austria has no pharmacy pages: its
 * page of on-duty pharmacies is the market's only.
 */

const RIS_APOTHEKENGESETZ = source(
	"https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10010169",
	"Bundeskanzleramt (RIS)",
);
const AT_1450 = source("https://www.1450.at", "1450 – Die Gesundheitsnummer");
const AT_CHAMBER = source(
	"https://www.apothekerkammer.at/apothekensuche",
	"Österreichische Apothekerkammer",
);
const AT_APOAPP = source(
	"https://www.apothekerkammer.at/apoapp",
	"Österreichische Apothekerkammer",
);
/** The chamber's release of 22 December 2025: about 220 pharmacies on duty every night. */
const AT_CHAMBER_RELEASE = source(
	"https://www.apothekerkammer.at/presse/oesterreichs-apotheken-sind-auch-an-feiertagen-immer-da-versandapotheken-nicht",
	"Österreichische Apothekerkammer",
);
const AT_HOTLINES = source(
	"https://www.gesundheit.gv.at/service/notruf/hotline.html",
	"Gesundheitsportal (gesundheit.gv.at)",
);

export const AT_DUTY_INFO: DutyMarketInfo = {
	country: "AT",
	systemSources: [RIS_APOTHEKENGESETZ, AT_CHAMBER_RELEASE],
	channels: [
		{
			id: "at-1450",
			kind: "phone",
			key: "health1450",
			number: "1450",
			dial: "1450",
			sources: [AT_1450],
		},
		{
			id: "at-apothekensuche",
			kind: "web",
			key: "apothekensuche",
			url: AT_CHAMBER.url,
			sources: [AT_CHAMBER],
		},
		{ id: "at-apoapp", kind: "app", key: "apoApp", url: AT_APOAPP.url, sources: [AT_APOAPP] },
	],
	areas: [],
	notes: [],
	emergency: [
		{ number: "144", dial: "144", label: "medical", sources: [AT_HOTLINES] },
		{ number: "112", dial: "112", label: "emergency", sources: [AT_HOTLINES] },
		{ number: "1450", dial: "1450", label: "advice", sources: [AT_HOTLINES] },
	],
};

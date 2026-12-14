import {
	type DutyArea,
	type DutyChannel,
	type DutyMarketInfo,
	type DutySource,
	source,
} from "./channels";

/*
 * Poland. The county board (zarząd powiatu) sets the duty rota: it receives each pharmacy's hours
 * and, where the county seat has at most 40,000 inhabitants and those hours leave nights or days
 * off uncovered, designates duty pharmacies by an annual resolution (elsewhere it may). A night
 * duty is by law only two hours between 19:00 and 23:00. The NFZ patient line gives the pharmacy
 * on duty nationwide; each county or city publishes its schedule. A county is the places'
 * department, its TERYT code (`1261` Kraków, `3262` Szczecin).
 */

const PRAWO_FARMACEUTYCZNE = source(
	"https://api.sejm.gov.pl/eli/acts/DU/2026/612/text.pdf",
	"Sejm RP (Dziennik Ustaw)",
);
const NFZ_TIP = source(
	"https://www.nfz.gov.pl/kontakt/telefoniczna-informacja-pacjenta/",
	"Narodowy Fundusz Zdrowia (NFZ)",
);
const PACJENT_112 = source("https://pacjent.gov.pl/pogotowie-i-numer-alarmowy", "pacjent.gov.pl");
const PACJENT_NISOZ = source(
	"https://pacjent.gov.pl/nocna-i-swiateczna-opieka-zdrowotna",
	"pacjent.gov.pl",
);
const RPP_TPK = source(
	"https://www.gov.pl/web/rpp/teleplatforma-pierwszego-kontaktu-czyli-pomoc-poza-godzinami-pracy-przychodni",
	"Rzecznik Praw Pacjenta",
);
const KRAKOW_BIP = source(
	"https://www.bip.krakow.pl/?sub_dok_id=22652",
	"Biuletyn Informacji Publicznej Miasta Krakowa",
);
const KRAKOW_24H = source(
	"https://www.krakow.pl/nasze_miasto/145442,artykul,apteki.html",
	"Magiczny Kraków (krakow.pl)",
);
const SZCZECIN_BIP = source(
	"https://bip.um.szczecin.pl/chapter_50771.asp",
	"Biuletyn Informacji Publicznej Urzędu Miasta Szczecin",
);

/** A city's published schedule of pharmacy hours (`page`), and its other pages. */
function city(code: string, name: string, page: DutySource, ...more: DutyChannel[]): DutyArea {
	return {
		id: code,
		departments: [code],
		channels: [
			{
				id: `pl-${code}-schedule`,
				kind: "web",
				key: "citySchedule",
				name,
				url: page.url,
				sources: [page],
			},
			...more,
		],
	};
}

export const PL_DUTY_INFO: DutyMarketInfo = {
	country: "PL",
	systemSources: [PRAWO_FARMACEUTYCZNE],
	channels: [
		{
			id: "pl-nfz-tip",
			kind: "phone",
			key: "nfzLine",
			number: "800 190 590",
			dial: "+48800190590",
			sources: [NFZ_TIP],
		},
		{
			id: "pl-nfz-tip-abroad",
			kind: "phone",
			key: "nfzLineAbroad",
			number: "(+48) 22 125 66 00",
			dial: "+48221256600",
			sources: [NFZ_TIP],
		},
	],
	areas: [
		city("1261", "Kraków", KRAKOW_BIP, {
			id: "pl-1261-24h",
			kind: "web",
			key: "krakow24h",
			url: KRAKOW_24H.url,
			sources: [KRAKOW_24H],
		}),
		city("3262", "Szczecin", SZCZECIN_BIP),
	],
	notes: [
		{ key: "dutyHours", sources: [PRAWO_FARMACEUTYCZNE] },
		{ key: "nightCare", sources: [PACJENT_NISOZ] },
	],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [PACJENT_112] },
		{ number: "999", dial: "999", label: "medical", sources: [PACJENT_112] },
		{
			number: "800 137 200",
			dial: "+48800137200",
			label: "outOfHours",
			detail: "tpk",
			sources: [RPP_TPK],
		},
	],
};

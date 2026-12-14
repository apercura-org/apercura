import { type DutyArea, type DutyChannel, type DutyMarketInfo, source } from "./channels";

/*
 * Italy. Pharmacies are on duty by rota (turni), set locally under each region's law: the
 * channels are a region's, a province's or a city's (the provincial Federfarma, the Ordine dei
 * Farmacisti, the local health authority). A province is its ISTAT supra-municipal code (the
 * places' department: `201` Torino, `017` Brescia), a region its ISTAT code. The provinces Apercura
 * reads a rota of (`IT_DUTY_SOURCES`: Friuli Venezia Giulia, Florence) have their live pages
 * instead; a province whose channel could not be verified has none here.
 */

const ER_LAW = source(
	"https://demetra.regione.emilia-romagna.it/al/articolo?urn=urn%3Anir%3Aregione.emilia.romagna%3Alegge%3A2016%3B2&dl=LR%2F10%2F2016%2FLR_2016_2_s1%2FLR_2016_2_s1_v1.xml&dl_db=y&dl_t=text%2Fxml&dl_a=y&dl_id=10&pr=idx%2C0%3Bartic%2C0%3Barticparziale%2C1&anc=tit3",
	"Regione Emilia-Romagna (Demetra)",
);
const NAPOLI_ORDINE = source(
	"https://www.ordinefarmacistinapoli.it/turni-farmacie",
	"Ordine dei Farmacisti della Provincia di Napoli",
);
const SALUTE_118 = source(
	"https://www.salute.gov.it/new/it/tema/112-118-e-pronto-soccorso/il-numero-118-e-il-numero-di-emergenza-unico-europeo-112/",
	"Ministero della Salute",
);
const SALUTE_112 = source(
	"https://www.salute.gov.it/new/it/tema/112-118-e-pronto-soccorso/numero-unico-europeo-le-emergenze-nue-112/",
	"Ministero della Salute",
);
const SALUTE_116117 = source(
	"https://www.salute.gov.it/new/it/tema/nuova-assistenza-distrettuale/numero-europeo-cure-non-urgenti-116117/",
	"Ministero della Salute",
);

/** The rota page of one body, for the provinces `departments` or the regions `regions`. */
function local(
	id: string,
	where: Pick<DutyArea, "departments" | "regions">,
	name: string,
	url: string,
	extra: DutyChannel[] = [],
): DutyArea {
	return {
		id,
		...where,
		channels: [
			{ id: `it-${id}`, kind: "web", key: "local", name, url, sources: [source(url, name)] },
			...extra,
		],
	};
}

const LOMBARDIA = source(
	"https://www.federfarmalombardia.it/servizi/app-mobile-farmacia-aperta/",
	"Federfarma Lombardia",
);
const ATS_BRESCIA = source("https://www.ats-brescia.it/farmacie", "ATS di Brescia");
const BOLZANO_ORDINE = source(
	"https://ordinefarmacisti.bz.it/cittadino/2026-calendario-dei-turni.html",
	"Ordine dei Farmacisti della Provincia di Bolzano",
);

/** The regions (ISTAT) where 116117 answers, and the autonomous province of Trento (`022`). */
const NUMBER_116117_REGIONS = [
	"13",
	"17",
	"18",
	"06",
	"12",
	"03",
	"14",
	"01",
	"20",
	"09",
	"10",
	"05",
];

export const IT_DUTY_INFO: DutyMarketInfo = {
	country: "IT",
	systemSources: [ER_LAW, NAPOLI_ORDINE],
	channels: [],
	areas: [
		local(
			"torino",
			{ departments: ["201"] },
			"Federfarma Torino",
			"https://www.federfarmatorino.it/farmacie/farmacie-di-turno/",
		),
		local(
			"valle-d-aosta",
			{ regions: ["02"] },
			"Azienda USL della Valle d'Aosta",
			"https://www.ausl.vda.it/farmacie/farmacie-di-turno",
		),
		{
			id: "lombardia",
			regions: ["03"],
			channels: [
				{
					id: "it-farmacia-aperta",
					kind: "app",
					key: "farmaciaAperta",
					url: LOMBARDIA.url,
					sources: [LOMBARDIA],
				},
			],
		},
		local(
			"milano",
			{ departments: ["215", "108", "098"] },
			"Federfarma Milano",
			"https://www.federfarmamilano.it/servizi/cerca_farmacia.asp",
		),
		{
			id: "brescia",
			departments: ["017"],
			channels: [
				{
					id: "it-ats-brescia",
					kind: "phone",
					key: "atsBrescia",
					number: "800 231 061",
					dial: "800231061",
					url: ATS_BRESCIA.url,
					sources: [ATS_BRESCIA],
				},
			],
		},
		local(
			"trento",
			{ departments: ["022"] },
			"Federfarma Trento",
			"https://www.trento.federfarma.it/Home/Servizi-al-cittadino/Turni-farmacie.aspx",
		),
		local("bolzano", { departments: ["021"] }, BOLZANO_ORDINE.publisher, BOLZANO_ORDINE.url, [
			{
				id: "it-apofarmbz",
				kind: "app",
				key: "apoFarmBz",
				url: BOLZANO_ORDINE.url,
				sources: [BOLZANO_ORDINE],
			},
		]),
		local(
			"belluno",
			{ departments: ["025"] },
			"Azienda ULSS 1 Dolomiti",
			"https://www.aulss1.veneto.it/farmacie-di-turno",
		),
		local(
			"venezia",
			{ departments: ["227"] },
			"Ordine dei Farmacisti della Provincia di Venezia",
			"https://www.ordinefarmacistivenezia.it/farmacie-di-turno.html",
		),
		local(
			"genova",
			{ departments: ["210"] },
			"Federfarma Genova",
			"https://www.federfarmagenova.it/",
		),
		local(
			"modena",
			{ departments: ["036"] },
			"Azienda USL di Modena",
			"https://www.ausl.mo.it/strutture/altre-strutture-territoriali/farmacie/ricerca-farmacie-per-turno",
		),
		local(
			"romagna",
			{ departments: ["040", "039", "099"] },
			"Azienda USL della Romagna",
			"https://www.auslromagna.it/luoghi/farmacie",
		),
		local("pisa", { departments: ["050"] }, "Federfarma Pisa", "https://www.federfarmapisa.it/"),
		local(
			"umbria",
			{ regions: ["10"] },
			"Federfarma Umbria",
			"https://www.umbria.federfarma.it/Home/Servizi-al-cittadino/Turni-farmacie.aspx",
		),
		local(
			"ancona",
			{ departments: ["042"] },
			"Ordine dei Farmacisti della Provincia di Ancona",
			"https://www.ordinefarmacistian.it/farmacie/turni.html",
		),
		local("napoli", { departments: ["263"] }, NAPOLI_ORDINE.publisher, NAPOLI_ORDINE.url),
		local(
			"bari",
			{ departments: ["272"] },
			"Federfarma Bari",
			"https://www.bari.federfarma.it/Home/Servizi-al-cittadino/Farmacia-di-turno-della-citta-di-Bari.aspx",
		),
		local(
			"reggio-calabria",
			{ departments: ["280"] },
			"Ordine dei Farmacisti della Provincia di Reggio Calabria",
			"https://www.ordinefarmacistireggiocalabria.it/turni-e-ferie.html",
		),
		local(
			"palermo",
			{ departments: ["282"] },
			"Ordine dei Farmacisti della Provincia di Palermo",
			"https://www.ordinefarmacistipalermo.it/turno.asp?c=NOTTURNO",
		),
		local(
			"cagliari",
			// The metropolitan city of Cagliari and the province of Sud Sardegna.
			{ departments: ["292", "111"] },
			"Ordine dei Farmacisti della Provincia di Cagliari",
			"https://www.ordinefarmacisticagliari.it/turni-farmacie.html",
		),
		local(
			"sassari",
			// The province of Sassari, under its former and its metropolitan code.
			{ departments: ["090", "290"] },
			"Federfarma Sassari",
			"https://www.federfarmasassari.it/turni",
		),
		{
			id: "116117",
			regions: NUMBER_116117_REGIONS,
			departments: ["022"],
			emergency: [
				{ number: "116117", dial: "116117", label: "outOfHours", sources: [SALUTE_116117] },
			],
		},
	],
	notes: [],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [SALUTE_112] },
		{ number: "118", dial: "118", label: "medical", sources: [SALUTE_118] },
	],
};

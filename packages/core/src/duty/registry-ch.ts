import { type DutyChannel, type DutyMarketInfo, type DutySource, source } from "./channels";

/*
 * Switzerland. There is no national rota, number or finder: the emergency pharmacy service is
 * organised canton by canton, mostly by the cantonal pharmacists' association, from rotas by
 * zone (Fribourg's six, Ticino's Circoli) to a single pharmacy the canton designates (Geneva's
 * pharma24) or no emergency pharmacy at all (Schwyz; Schaffhausen outside its hours). Many duty
 * pharmacies open on call rather than all night. A canton is the places' region (`ZH`, `GE`), a
 * district or Verwaltungskreis their department (`246` Bern-Mittelland, `2601` Delémont). A
 * canton whose official pages name no pharmacy channel (Uri, Obwalden, Nidwalden, Glarus, both
 * Appenzells) has only its out-of-hours doctor here; pharmacies that associations or towns list
 * as open around the clock are not designated by a canton, and are left out.
 */

const CH_CH = source("https://www.ch.ch/de/sicherheit-und-recht/gefahren-und-notfalle/", "ch.ch");
const BAKOM = source(
	"https://www.bakom.admin.ch/de/weitere-nummern-kostenpflichtig-oder-gratis",
	"Bundesamt für Kommunikation BAKOM",
);
const LOA_V = source(
	"https://pharmasuisse.org/system/files/media/documents/2025-10/Tarifstruktur-Vertrag_LOA_V_de_1.pdf",
	"pharmaSuisse",
);
const LOA_V_INTRO = source(
	"https://pharmasuisse.org/de/handlungsfelder/tarife-und-preise/tarifvertrag-loa",
	"pharmaSuisse",
);

const ZH_CANTON = source("https://www.zh.ch/de/gesundheit/notfall-rettung.html", "Kanton Zürich");
const AVKZ = source(
	"https://www.avkz.ch/notfalldienst",
	"Apothekerverband des Kantons Zürich (AVKZ)",
);
const BERN_CITY = source(
	"https://www.bern.ch/themen/gesundheit-alter-und-soziales/behinderungen-und-inklusion/angebote-in-gebaerdensprache/notfall-was-tun",
	"Stadt Bern",
);
const STAVE = source("https://stave.ch/Der-Notfalldienst/", "STAVE (stave.ch)");
const BIEL = source("https://www.biel-bienne.ch/de/notfallnummern.html/1115", "Stadt Biel");
const LUZERN = source(
	"https://www.apoluzern.ch/apotheken/notfalldienst",
	"Luzerner Apotheker Verein",
);
const SCHWYZ = source(
	"https://www.sz.ch/departement-des-innern/amt-fuer-gesundheit-und-soziales/gesundheit/medizinische-dienste/notfalldienste.html/8756-8758-8802-9316-9317-12587-12685-12632",
	"Kanton Schwyz",
);
const OBWALDEN = source("https://www.ow.ch/sicherheit/5086", "Kanton Obwalden");
const NIDWALDEN = source("https://www.nw.ch/gesundheitsamtnotfallnummer", "Kanton Nidwalden");
const GLARUS = source(
	"https://www.gl.ch/verwaltung/finanzen-und-gesundheit/gesundheit/notfallnummern.html/1691",
	"Kanton Glarus",
);
const RISCH = source(
	"https://www.zg.ch/behoerden/gemeinden/risch-rotkreuz/verwaltung/soziales-gesundheit/gesundheit-krankheit-und-pflege/notfallnummern",
	"Gemeinde Risch",
);
const ZUG = source(
	"https://zg.ch/de/gesundheit/notfall-und-rettungsdienst/verhalten-im-notfall",
	"Kanton Zug",
);
const FRIBOURG = source(
	"https://www.pharmaciesfribourg.ch/fr/prestations-et-conseils/pharmacie-de-garde",
	"Société des pharmaciens fribourgeois",
);
const SOLOTHURN = source("https://avso.ch/notfalldienst-apotheken/", "Apothekerverein Solothurn");
const MNZ = source("https://www.mnznotruf.ch/", "Stiftung Medizinische Notrufzentrale");
const BASELLAND = source(
	"https://www.apotheken-baselland.ch",
	"Basellandschaftlicher Apotheker-Verband",
);
const SCHAFFHAUSEN = source(
	"https://sh.ch/CMS/get/file/69283655-61ba-4d85-88f9-7bcbf774fc3f",
	"Kanton Schaffhausen",
);
const APPENZELL_IR = source(
	"https://www.ai.ch/themen/gesundheit-alter-und-soziales/gesundheitsversorgung/rettungswesen-und-notfallversorgung",
	"Kanton Appenzell Innerrhoden",
);
const ST_GALLEN = source(
	"https://www.hallo.sg.ch/de/gesundheit/medizinische-hilfe/_jcr_content/pdfonthefly.ocFile/medizinische-hilfe-de.pdf",
	"Kanton St.Gallen",
);
const GRAUBUENDEN = source(
	"https://www.apothekengraubuenden.ch/notfall",
	"Bündner Apothekerverband",
);
const AARGAU = source("https://apotheken-aargau.ch/notfall/", "Aargauischer Apothekerverband");
const THURGAU = source("https://www.apotheken-thurgau.ch/notfall-nr/", "Apotheken Thurgau");
const OFCT = source(
	"https://www.ofct.ch/farmacieturno/",
	"Ordine dei Farmacisti del Cantone Ticino",
);
const SVPH = source("https://garde.svph.ch", "Société vaudoise de pharmacie");
const URGENCES_SANTE = source(
	"https://www.urgences-sante.ch/item/129-pharmacies-de-garde-vaudoise",
	"Urgences Santé",
);
const VAUD = source(
	"https://www.vd.ch/actualites/communiques-de-presse-de-letat-de-vaud/detail/communique/la-centrale-telephonique-des-medecins-de-garde-ctmg-devient-la-centrale-sante-et-repond-au-058-6-116-116",
	"État de Vaud",
);
const VALAIS = source(
	"https://www.pharmavalais.ch/fr/informations-pratiques/pharmacies-de-garde-43/",
	"pharmaValais – Association valaisanne des pharmaciens",
);
const ONP = source("https://www.onp.ch/Service-de-garde", "Ordre Neuchâtelois des Pharmaciens");
const GENEVE = source(
	"https://www.ge.ch/actualite/ouverture-pharma24-partenariat-public/prive-garantir-bon-medicament-au-bon-moment-25-04-2017",
	"République et canton de Genève",
);
const PHARMA_GENEVE = source("https://pharmageneve.swiss/pharmacie-de-garde/", "Pharma Genève");
const JURA = source(
	"https://www.jura.ch/fr/Autorites/Administration/CHA/SIC/Urgences/Numeros-d-urgence-Urgence.html",
	"République et Canton du Jura",
);

/** The emergency pharmacy page of a cantonal association (`name`), as its page is. */
function association(id: string, name: string, page: DutySource): DutyChannel {
	return { id: `ch-${id}`, kind: "web", key: "association", name, url: page.url, sources: [page] };
}

/** A phone line, dialled in E.164 (`dial`) as the page writes it (`number`). */
function line(
	id: string,
	key: string,
	number: string,
	dial: string,
	sources: readonly DutySource[],
	name?: string,
): DutyChannel {
	return { id: `ch-${id}`, kind: "phone", key, ...(name ? { name } : {}), number, dial, sources };
}

export const CH_DUTY_INFO: DutyMarketInfo = {
	country: "CH",
	systemSources: [FRIBOURG, OFCT, SCHWYZ, GENEVE],
	channels: [],
	areas: [
		{
			id: "zh",
			regions: ["ZH"],
			channels: [
				line("zh-aerztefon", "aerztefon", "0800 33 66 55", "+41800336655", [ZH_CANTON]),
				line("zh-apofon", "apoFon", "0900 55 35 55", "+41900553555", [AVKZ]),
				association("zh-avkz", AVKZ.publisher, AVKZ),
			],
		},
		{
			id: "bern-city",
			// Bern and its surrounding communes, in the Verwaltungskreis Bern-Mittelland.
			departments: ["246"],
			channels: [line("be-bern", "bernLine", "0900 98 99 00", "+41900989900", [BERN_CITY, STAVE])],
			notes: [{ key: "bernSurcharge", sources: [STAVE] }],
		},
		{
			id: "biel-bienne",
			departments: ["242"],
			channels: [line("be-biel", "bielLine", "0842 24 24 24", "+41842242424", [BIEL])],
		},
		{
			id: "lu",
			regions: ["LU"],
			channels: [association("lu-association", LUZERN.publisher, LUZERN)],
			notes: [{ key: "luzernNight", sources: [LUZERN] }],
			emergency: [
				{
					number: "0900 11 14 14",
					dial: "+41900111414",
					label: "outOfHours",
					detail: "perMinute323",
					sources: [LUZERN],
				},
			],
		},
		{
			id: "sz",
			regions: ["SZ"],
			channels: [
				{
					id: "ch-sz-canton",
					kind: "web",
					key: "cantonPage",
					name: SCHWYZ.publisher,
					url: SCHWYZ.url,
					sources: [SCHWYZ],
				},
			],
			notes: [{ key: "schwyzNone", sources: [SCHWYZ] }],
		},
		{
			id: "ow",
			regions: ["OW"],
			emergency: [
				{
					number: "+41 41 660 33 77",
					dial: "+41416603377",
					label: "outOfHours",
					sources: [OBWALDEN],
				},
			],
		},
		{
			id: "nw",
			regions: ["NW"],
			emergency: [
				{
					number: "+41 41 610 81 61",
					dial: "+41416108161",
					label: "outOfHours",
					sources: [NIDWALDEN],
				},
			],
		},
		{
			id: "gl",
			regions: ["GL"],
			emergency: [
				{
					number: "0844 33 66 33",
					dial: "+41844336633",
					label: "outOfHours",
					detail: "glarusNord",
					sources: [GLARUS],
				},
				{
					number: "0844 44 66 44",
					dial: "+41844446644",
					label: "outOfHours",
					detail: "glarus",
					sources: [GLARUS],
				},
				{
					number: "0844 55 66 55",
					dial: "+41844556655",
					label: "outOfHours",
					detail: "glarusSued",
					sources: [GLARUS],
				},
			],
		},
		{
			id: "zg",
			regions: ["ZG"],
			channels: [line("zg-line", "zugLine", "041 720 10 00", "+41417201000", [RISCH])],
			emergency: [
				{
					number: "0900 008 008",
					dial: "+41900008008",
					label: "outOfHours",
					detail: "perMinute323",
					sources: [ZUG],
				},
			],
		},
		{
			id: "fr",
			regions: ["FR"],
			channels: [line("fr-line", "fribourgLine", "0800 146 000", "+41800146000", [FRIBOURG])],
			notes: [
				{ key: "onCall", sources: [FRIBOURG] },
				{ key: "nonUrgentFee", sources: [FRIBOURG] },
			],
			emergency: [
				{ number: "0800 170 171", dial: "+41800170171", label: "outOfHours", sources: [FRIBOURG] },
			],
		},
		{
			id: "so",
			regions: ["SO"],
			channels: [association("so-association", SOLOTHURN.publisher, SOLOTHURN)],
		},
		{
			id: "basel",
			regions: ["BS", "BL"],
			channels: [line("basel-mnz", "mnz", "061 261 15 15", "+41612611515", [MNZ, BASELLAND])],
		},
		{
			id: "sh",
			regions: ["SH"],
			notes: [{ key: "schaffhausenHours", sources: [SCHAFFHAUSEN] }],
		},
		{
			id: "ai",
			regions: ["AI"],
			emergency: [
				{
					number: "071 788 73 34",
					dial: "+41717887334",
					label: "outOfHours",
					detail: "triage24h",
					sources: [APPENZELL_IR],
				},
			],
		},
		{
			id: "sg",
			regions: ["SG"],
			channels: [{ id: "ch-sg-notice", kind: "notice", key: "windowList", sources: [ST_GALLEN] }],
			emergency: [
				{
					number: "0900 144 144",
					dial: "+41900144144",
					label: "outOfHours",
					detail: "stGallenCity",
					sources: [ST_GALLEN],
				},
			],
		},
		{
			id: "gr",
			regions: ["GR"],
			channels: [
				line("gr-line", "grLine", "081 256 20 89", "+41812562089", [GRAUBUENDEN]),
				association("gr-association", GRAUBUENDEN.publisher, GRAUBUENDEN),
			],
		},
		{
			id: "ag",
			regions: ["AG"],
			channels: [line("ag-line", "aargauLine", "0800 300 001", "+41800300001", [AARGAU])],
		},
		{
			id: "tg",
			regions: ["TG"],
			channels: [
				line("tg-west", "thurgauLine", "079 698 31 31", "+41796983131", [THURGAU], "Thurgau West"),
				line("tg-ost", "thurgauLine", "079 698 31 32", "+41796983132", [THURGAU], "Thurgau Ost"),
			],
		},
		{
			id: "ti",
			regions: ["TI"],
			channels: [association("ti-ofct", OFCT.publisher, OFCT)],
			notes: [{ key: "ticinoOnCall", sources: [OFCT] }],
		},
		{
			id: "vd",
			regions: ["VD"],
			channels: [association("vd-svph", SVPH.publisher, SVPH)],
		},
		{
			id: "vd-ne",
			regions: ["VD", "NE"],
			channels: [
				line("centrale-sante", "centraleSante", "058 6 116 116", "+41586116116", [
					VAUD,
					URGENCES_SANTE,
					ONP,
				]),
			],
		},
		{
			id: "ne",
			regions: ["NE"],
			channels: [association("ne-onp", ONP.publisher, ONP)],
			notes: [{ key: "neuchatelFee", sources: [ONP] }],
		},
		{
			id: "vs",
			regions: ["VS"],
			channels: [
				line("vs-romand", "valaisLine", "0800 558 143", "+41800558143", [VALAIS], "Valais romand"),
				line("vs-haut", "valaisLine", "0848 39 39 39", "+41848393939", [VALAIS], "Haut-Valais"),
			],
			notes: [{ key: "nonUrgentFee", sources: [VALAIS] }],
			emergency: [
				{
					number: "0848 200 300",
					dial: "+41848200300",
					label: "outOfHours",
					detail: "nonVital",
					sources: [VALAIS],
				},
			],
		},
		{
			id: "ge",
			regions: ["GE"],
			channels: [association("ge-pharma-geneve", PHARMA_GENEVE.publisher, PHARMA_GENEVE)],
			notes: [{ key: "geneveRota", sources: [PHARMA_GENEVE] }],
			designated: [
				{
					name: "pharma24",
					town: "Genève",
					address: "Boulevard de la Cluse 38, 1205 Genève",
					phone: "+41228080018",
					hours: "allDay",
					sources: [GENEVE, PHARMA_GENEVE],
				},
			],
		},
		{
			id: "ju",
			regions: ["JU"],
			channels: [
				{
					id: "ch-ju-canton",
					kind: "web",
					key: "cantonPage",
					name: JURA.publisher,
					url: JURA.url,
					sources: [JURA],
				},
			],
			emergency: [
				{ number: "058 733 00 00", dial: "+41587330000", label: "outOfHours", sources: [JURA] },
			],
		},
		{
			id: "ju-delemont",
			departments: ["2601"],
			channels: [
				line("ju-delemont", "districtLine", "079 746 35 45", "+41797463545", [JURA], "Delémont"),
			],
		},
		{
			id: "ju-franches-montagnes",
			departments: ["2602"],
			channels: [
				line(
					"ju-fm-1",
					"districtLine",
					"032 953 12 01",
					"+41329531201",
					[JURA],
					"Franches-Montagnes",
				),
				line(
					"ju-fm-2",
					"districtLine",
					"032 951 12 03",
					"+41329511203",
					[JURA],
					"Franches-Montagnes",
				),
			],
		},
	],
	notes: [{ key: "emergencyItem", sources: [LOA_V, LOA_V_INTRO] }],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [CH_CH, BAKOM] },
		{ number: "144", dial: "144", label: "medical", sources: [CH_CH, BAKOM] },
		{ number: "145", dial: "145", label: "poison", sources: [CH_CH, BAKOM] },
		{ number: "117", dial: "117", label: "police", sources: [CH_CH] },
		{ number: "118", dial: "118", label: "fire", sources: [CH_CH] },
	],
};

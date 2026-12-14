import { type DutyArea, type DutyChannel, type DutyMarketInfo, source } from "./channels";

/*
 * Spain. Pharmacies are on duty by rota (guardias), under each autonomous community's rules; the
 * General Council of the colleges of pharmacists lists every province's duty page, and most
 * provincial colleges run their own search. A province is its INE code (the places'
 * department). The provinces Apercura reads a rota of (`ES_DUTY_SOURCES`) have their live pages
 * instead; a college whose page could not be opened, or carried injected links (Ávila's), is left
 * to the national finder.
 */

const BOE_LEY_16_1997 = source(
	"https://www.boe.es/buscar/act.php?id=BOE-A-1997-9022",
	"Agencia Estatal Boletín Oficial del Estado",
);
const CGCOF = source(
	"https://www.farmaceuticos.com/farmacias-de-guardia/",
	"Consejo General de Colegios Oficiales de Farmacéuticos",
);
const SANIDAD_URGENCIAS = source(
	"https://www.sanidad.gob.es/estadEstudios/estadisticas/docs/siap/Organizacion_Urgencia_extrahospitalaria_SNS_2022.pdf",
	"Ministerio de Sanidad",
);
const CATSALUT = source(
	"https://catsalut.gencat.cat/ca/serveis-sanitaris/atencio-farmaceutica/",
	"Servei Català de la Salut (CatSalut)",
);
const EUSKADI = source(
	"https://www.euskadi.eus/informacion/farmacias-de-guardia/web01-a2farbil/es/",
	"Gobierno Vasco (euskadi.eus)",
);
const CACOF = source(
	"https://www.cacof.es/buscadores/",
	"Consejo Andaluz de Colegios Oficiales de Farmacéuticos",
);
const COFCAM = source(
	"https://farmaciasdeguardia.cofcam.es/",
	"Consejo de Colegios Oficiales de Farmacéuticos de Castilla-La Mancha",
);
const SESCAM = source(
	"https://sanidad.castillalamancha.es/ciudadanos/mi-salud-digital/preguntas-frecuentes/Mi%20Salud%20Digital",
	"Consejería de Sanidad de Castilla-La Mancha",
);

/** The CGCOF's finder of one province (`id` its INE code). */
const cgcofFinder = (code: string) =>
	`https://farmaciasguardia.farmaceuticos.com/web_guardias/publico/Provincia_pNew.asp?id=${code}`;

/** A province's own duty page, run by `name`. */
function college(code: string, name: string, url: string): DutyChannel {
	return { id: `es-${code}`, kind: "web", key: "college", name, url, sources: [source(url, name)] };
}

/** A regional page that serves several provinces. */
function regional(
	id: string,
	key: string,
	url: string,
	sources: DutyChannel["sources"],
): DutyChannel {
	return { id, kind: "web", key, url, sources };
}

const CATALONIA: DutyChannel = regional("es-catsalut", "catsalut", CATSALUT.url, [CATSALUT]);
const BASQUE: DutyChannel = regional("es-euskadi", "euskadi", EUSKADI.url, [EUSKADI]);
const ANDALUSIA: DutyChannel = regional("es-cacof", "cacof", CACOF.url, [CACOF]);
const CASTILLA_LA_MANCHA: DutyChannel = regional("es-cofcam", "cofcam", COFCAM.url, [COFCAM]);
const MI_SALUD_DIGITAL: DutyChannel = {
	id: "es-mi-salud-digital",
	kind: "app",
	key: "miSaludDigital",
	url: "https://sescam.jccm.es/misaluddigital/",
	sources: [SESCAM],
};

/** A province and its channels, its own first. */
const province = (code: string, ...channels: DutyChannel[]): DutyArea => ({
	id: code,
	departments: [code],
	channels,
});

export const ES_DUTY_INFO: DutyMarketInfo = {
	country: "ES",
	systemSources: [BOE_LEY_16_1997],
	channels: [{ id: "es-cgcof", kind: "web", key: "cgcof", url: CGCOF.url, sources: [CGCOF] }],
	areas: [
		province(
			"01",
			college(
				"01",
				"Colegio Oficial de Farmacéuticos de Álava",
				"https://cofalava.org/farmacias-de-guardia/?idmenu=1014",
			),
			BASQUE,
		),
		province("02", CASTILLA_LA_MANCHA),
		province(
			"03",
			college(
				"03",
				"Colegio Oficial de Farmacéuticos de Alicante",
				"https://www.cofalicante.com/farmacias-de-guardia/",
			),
		),
		province(
			"04",
			college(
				"04",
				"Colegio Oficial de Farmacéuticos de Almería",
				"https://www.cofalmeria.com/buscador-de-farmacias/?activo_guardias=on",
			),
			ANDALUSIA,
		),
		province(
			"05",
			college("05", "Consejo General de Colegios Oficiales de Farmacéuticos", cgcofFinder("05")),
		),
		province(
			"06",
			college(
				"06",
				"Colegio Oficial de Farmacéuticos de Badajoz",
				"https://cofbadajoz.com/farmacias-de-guardia/",
			),
		),
		province(
			"07",
			college(
				"07",
				"Col·legi Oficial de Farmacèutics de les Illes Balears",
				"https://www.cofib.es/es/llistat_guardies.aspx",
			),
		),
		province(
			"08",
			college("08", "Col·legi de Farmacèutics de Barcelona", "https://www.farmaguia.net/desktop/"),
			CATALONIA,
		),
		province(
			"09",
			college("09", "Consejo General de Colegios Oficiales de Farmacéuticos", cgcofFinder("09")),
		),
		province(
			"10",
			college(
				"10",
				"Colegio Oficial de Farmacéuticos de Cáceres",
				"https://farmacias.cofcaceres.es/",
			),
		),
		province(
			"11",
			college(
				"11",
				"Colegio Oficial de Farmacéuticos de Cádiz",
				"https://www.cofcadiz.es/farmacias-de-guardia/",
			),
			ANDALUSIA,
		),
		province(
			"13",
			college(
				"13",
				"Colegio Oficial de Farmacéuticos de Ciudad Real",
				"https://www.cofciudadreal.com/buscador-farmacias-de-guardia/",
			),
			CASTILLA_LA_MANCHA,
		),
		province(
			"14",
			college(
				"14",
				"Colegio Oficial de Farmacéuticos de Córdoba",
				"https://www.cofco.org/guardias-2026/",
			),
			ANDALUSIA,
		),
		province(
			"15",
			college(
				"15",
				"Colegio Oficial de Farmacéuticos de A Coruña",
				"https://www.cofc.es/farmacia/index",
			),
		),
		province("16", CASTILLA_LA_MANCHA),
		province(
			"17",
			college(
				"17",
				"Col·legi Oficial de Farmacèutics de Girona",
				"https://www.cofgi.org/farmacies/farmacies-de-guardia",
			),
			CATALONIA,
		),
		// Granada's college page could not be read: the Andalusian council's search.
		province("18", ANDALUSIA),
		province("19", CASTILLA_LA_MANCHA, MI_SALUD_DIGITAL),
		province(
			"20",
			college(
				"20",
				"Colegio Oficial de Farmacéuticos de Gipuzkoa",
				"https://www.cofgipuzkoa.eus/ciudadano/farmacias-gipuzkoa/farmacias-de-guardia-2/",
			),
			BASQUE,
		),
		province(
			"21",
			college(
				"21",
				"Colegio Oficial de Farmacéuticos de Huelva",
				"https://cofhuelva.org/cuadro-de-guardias",
			),
			ANDALUSIA,
		),
		province(
			"22",
			college(
				"22",
				"Colegio Oficial de Farmacéuticos de Huesca",
				"https://www.cofhuesca.com/farmacias-de-guardia",
			),
		),
		province(
			"23",
			college(
				"23",
				"Colegio Oficial de Farmacéuticos de Jaén",
				"https://www.farmaceuticosdejaen.es/Paginas/Farmacias_Guardia.asp",
			),
			ANDALUSIA,
		),
		province(
			"24",
			college(
				"24",
				"Colegio Oficial de Farmacéuticos de León",
				"https://www.cofleon.es/index.php/farmacias-de-guardia/",
			),
		),
		// Lleida's college page could not be read: CatSalut's page of the four provinces.
		province("25", CATALONIA),
		province(
			"26",
			college(
				"26",
				"Colegio Oficial de Farmacéuticos de La Rioja",
				"https://farmaceuticosdelarioja.es/farmacias-de-guardia/",
			),
		),
		province(
			"29",
			college(
				"29",
				"Ilustre Colegio Oficial de Farmacéuticos de Málaga",
				"https://www.icofma.es/farmacias-guardia/",
			),
			ANDALUSIA,
		),
		province(
			"30",
			college(
				"30",
				"Servicio Murciano de Salud (MurciaSalud)",
				"https://www.murciasalud.es/en/web/catalogo-de-asociaciones/-/farmacias-cof",
			),
		),
		province(
			"32",
			college(
				"32",
				"Colegio Oficial de Farmacéuticos de Ourense",
				"https://www.cofourense.es/buscador-de-farmacias-de-guardia/",
			),
		),
		province(
			"34",
			college(
				"34",
				"Colegio Oficial de Farmacéuticos de Palencia",
				"http://www.cofpalencia.org/PUBLICO/CALENDARIOS%20DE%20GUARDIA/menu_calendarios_guardia.htm",
			),
		),
		province(
			"35",
			college(
				"35",
				"Colegio Oficial de Farmacéuticos de Las Palmas",
				"https://www.coflaspalmas.es/es/buscador-de-farmacias/",
			),
		),
		province(
			"36",
			college(
				"36",
				"Colegio Oficial de Farmacéuticos de Pontevedra",
				"https://cofpo.org/inicio/farmacias/farmacias-de-guardia/",
			),
		),
		province(
			"37",
			college("37", "Consejo General de Colegios Oficiales de Farmacéuticos", cgcofFinder("37")),
		),
		province(
			"38",
			college(
				"38",
				"Colegio Oficial de Farmacéuticos de Santa Cruz de Tenerife",
				"https://www.coftenerife.es/ciudadano/farmacias-de-guardia",
			),
		),
		province(
			"40",
			college(
				"40",
				"Colegio Oficial de Farmacéuticos de Segovia",
				"https://cofsegovia.com/farmacias-de-guardia/",
			),
		),
		province(
			"41",
			college(
				"41",
				"Colegio Oficial de Farmacéuticos de Sevilla",
				"https://www.farmaceuticosdesevilla.es/ciudadanos/utilidades/localizador-de-farmacias/",
			),
			ANDALUSIA,
		),
		province(
			"42",
			college(
				"42",
				"Colegio Oficial de Farmacéuticos de Soria",
				"https://www.cofsoria.es/ciudadanos/farmacias-de-guardia/",
			),
		),
		province(
			"43",
			college(
				"43",
				"Col·legi Oficial de Farmacèutics de Tarragona",
				"https://www.coft.cat/font/guardies.php",
			),
			CATALONIA,
		),
		province(
			"44",
			college(
				"44",
				"Colegio Oficial de Farmacéuticos de Teruel",
				"https://www.cofteruel.org/ciudadanos/listado-de-farmacias/",
			),
		),
		province("45", CASTILLA_LA_MANCHA),
		province(
			"46",
			college(
				"46",
				"Muy Ilustre Colegio Oficial de Farmacéuticos de Valencia",
				"https://www.micof.es/apartados/buscar_farmacias",
			),
		),
		province(
			"47",
			college(
				"47",
				"Colegio Oficial de Farmacéuticos de Valladolid",
				"https://ciudadanos.farmaceuticosdevalladolid.es/FarmaciasGuardia.aspx",
			),
		),
		province(
			"48",
			college(
				"48",
				"Colegio Oficial de Farmacéuticos de Bizkaia",
				"https://www.cofbizkaia.net/Sec_DF/wf_DirectorioFarmaciaGuardialst.aspx?IdMenu=52",
			),
			BASQUE,
		),
		province(
			"49",
			college("49", "Colegio Oficial de Farmacéuticos de Zamora", "https://cofzamora.es/"),
		),
		province(
			"51",
			college("51", "Consejo General de Colegios Oficiales de Farmacéuticos", cgcofFinder("51")),
		),
		province(
			"52",
			college(
				"52",
				"Colegio Oficial de Farmacéuticos de Melilla",
				"https://www.cofmelilla.es/buscador-de-farmacias/?activo_guardias=on",
			),
		),
	],
	notes: [],
	emergency: [{ number: "112", dial: "112", label: "emergency", sources: [SANIDAD_URGENCIAS] }],
};

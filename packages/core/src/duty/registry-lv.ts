import { type DesignatedPharmacy, type DutyMarketInfo, source } from "./channels";

/*
 * Latvia. There is no rota: working round the clock ("Strādā visu diennakti") is a special
 * condition of a pharmacy's licence, which the State Agency of Medicines (Zāļu valsts aģentūra,
 * ZVA) records, with a window at the entrance for the night. A municipality without a 24-hour
 * pharmacy may ask the agency to hold a competition among its pharmacies. The agency's map filters
 * the pharmacies licensed for 24 hours; the six on its register on 2026-12-13 (three in Rīga, one
 * each in Ādaži, Ventspils and Jelgava) are printed on every page, a short national list that
 * changes: re-checked at each publication.
 */

const ZVA_MAP = source("https://dati.zva.gov.lv/aptieku-karte/", "Zāļu valsts aģentūra");
const ZVA_MAP_NEWS = source(
	"https://www.zva.gov.lv/lv/jaunumi-un-publikacijas/jaunumi/aptieku-karte-jaunas-iespejas-un-ertaka-lietosana",
	"Zāļu valsts aģentūra",
);
const ZVA_CONDITIONS = source(
	"https://www.zva.gov.lv/lv/industrijai/aptiekas/jauna-aptieka/specialas-darbibas-nosacijumi",
	"Zāļu valsts aģentūra",
);
const ZVA_MUNICIPALITIES = source(
	"https://www.zva.gov.lv/lv/industrijai/aptiekas/pasvaldibu-tiesibas-atvert-aptiekas",
	"Zāļu valsts aģentūra",
);
const NMPD = source(
	"https://www.nmpd.gov.lv/lv/ka-pareizi-izsaukt-nmpd-mediku-brigadi",
	"Neatliekamās medicīniskās palīdzības dienests",
);
const VMNVD = source(
	"https://www.vmnvd.gov.lv/lv/gimenes-arstu-konsultativais-talrunis",
	"Nacionālais veselības dienests",
);

/** A pharmacy the agency's register shows as licensed to work round the clock. */
const licensed24h = (name: string, town: string, address: string): DesignatedPharmacy => ({
	name,
	town,
	address,
	hours: "licensed24h",
	sources: [ZVA_MAP],
});

export const LV_DUTY_INFO: DutyMarketInfo = {
	country: "LV",
	systemSources: [ZVA_CONDITIONS, ZVA_MUNICIPALITIES],
	channels: [
		{
			id: "lv-zva-map",
			kind: "web",
			key: "zvaMap",
			url: ZVA_MAP.url,
			sources: [ZVA_MAP, ZVA_MAP_NEWS],
		},
	],
	areas: [],
	notes: [{ key: "nightWindow", sources: [ZVA_CONDITIONS] }],
	designated: [
		licensed24h("Jaunā Torņakalna aptieka", "Rīga", "Vienības gatve 49"),
		licensed24h("Kamēlijas aptieka", "Rīga", "Brīvības iela 74-26"),
		licensed24h("BENU aptieka – 27", "Rīga", "Aleksandra Čaka iela 104"),
		licensed24h("Mēness aptieka 222", "Ādaži", "Rīgas gatve 5"),
		licensed24h("BENU aptieka -29", "Ventspils", "Ganību iela 8"),
		licensed24h("Benu aptieka-65", "Jelgava", "Lielā iela 36-2"),
	],
	emergency: [
		{ number: "113", dial: "113", label: "medical", sources: [NMPD] },
		{ number: "112", dial: "112", label: "emergency", detail: "noNetwork", sources: [NMPD] },
		{
			number: "66016001",
			dial: "+37166016001",
			label: "advice",
			detail: "familyDoctors",
			sources: [VMNVD],
		},
	],
};

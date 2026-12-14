import { type DutyChannel, type DutyMarketInfo, type DutySource, source } from "./channels";

/*
 * Slovenia. Duty is not a rota: twelve duty pharmacies, run by the public pharmacy institutions
 * (javni lekarniški zavodi) and one concessionaire, serve round the clock or at set duty hours,
 * and the Chamber of Pharmacy (Lekarniška zbornica Slovenije) lists them; some other units keep
 * short local duty hours. Each institution sets its own duty rules and any duty surcharge.
 * Slovenia has only its market's page: it prints the twelve, the institutions' duty pages whose
 * hours were verified (Ljubljana, Maribor, Kranj, Koper) and their rules.
 */

const LZS = source("https://www.lzs.si/mreza-lekarn/", "Lekarniška zbornica Slovenije");
const LJUBLJANA = source(
	"https://www.lekarnaljubljana.si/info/dezurna-lekarniska-sluzba-namenjena-nujnim-primero",
	"Lekarna Ljubljana",
);
const MARIBOR = source(
	"https://www.mb-lekarne.si/lekarniske-enote/lekarna-tabor-dezurna-lekarna",
	"Lekarne Maribor",
);
const CELJE = source(
	"https://moc.celje.si/za-obcane/zdravje-in-socialno-varstvo/nujna-medicinska-pomoc/",
	"Mestna občina Celje",
);
const GORENJSKA = source(
	"https://www.gorenjske-lekarne.si/enote-gorenjske-lekarne/lekarna-kranj",
	"Gorenjske lekarne",
);
const KOPER = source(
	"https://obalne-lekarne.si/nase-lekarne/lekarna/lekarna-koper/",
	"Obalne lekarne",
);
const GOV_SI = source("https://www.gov.si/en/topics/emergency-call/", "GOV.SI");

/** A public pharmacy institution's duty page. */
const institution = (slug: string, page: DutySource): DutyChannel => ({
	id: `si-institution-${slug}`,
	kind: "web",
	key: "institution",
	name: page.publisher,
	url: page.url,
	sources: [page],
});

export const SI_DUTY_INFO: DutyMarketInfo = {
	country: "SI",
	systemSources: [LZS],
	channels: [
		{ id: "si-lzs", kind: "web", key: "lzs", url: LZS.url, sources: [LZS] },
		institution("ljubljana", LJUBLJANA),
		institution("maribor", MARIBOR),
		institution("gorenjska", GORENJSKA),
		institution("koper", KOPER),
	],
	areas: [],
	notes: [
		{ key: "ljubljanaUrgent", sources: [LJUBLJANA] },
		{ key: "mariborSurcharge", sources: [MARIBOR] },
		{ key: "koperSurcharge", sources: [KOPER] },
	],
	designated: [
		{
			name: "Lekarna pri Polikliniki",
			town: "Ljubljana",
			phone: "+38612306100",
			hours: "ljubljana",
			sources: [LZS, LJUBLJANA],
		},
		{ name: "Lekarna Trbovlje", town: "Trbovlje", sources: [LZS] },
		{
			name: "Lekarna Glazija",
			town: "Celje",
			address: "Ljubljanska cesta 20b",
			phone: "+38634250250",
			hours: "allDay",
			sources: [LZS, CELJE],
		},
		{ name: "Lekarna Nova Gorica", town: "Nova Gorica", sources: [LZS] },
		{
			name: "Lekarna Koper",
			town: "Koper",
			address: "Kidričeva 2",
			phone: "+38656110000",
			hours: "koper",
			sources: [LZS, KOPER],
		},
		{ name: "Lekarna Novo mesto", town: "Novo mesto", sources: [LZS] },
		{
			name: "Lekarna Kranj",
			town: "Kranj",
			address: "Bleiweisova cesta 8",
			phone: "+38642016134",
			hours: "kranj",
			sources: [LZS, GORENJSKA],
		},
		{
			name: "Lekarna Tabor",
			town: "Maribor",
			address: "Ljubljanska ulica 9",
			phone: "+38623207910",
			hours: "maribor",
			sources: [LZS, MARIBOR],
		},
		{ name: "Lekarna Ptuj", town: "Ptuj", sources: [LZS] },
		{ name: "Lekarna Toplek", town: "Ptuj", sources: [LZS] },
		{ name: "Lekarna Murska Sobota", town: "Murska Sobota", sources: [LZS] },
		{ name: "Lekarna Center", town: "Velenje", sources: [LZS] },
	],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [GOV_SI, CELJE] },
		{ number: "113", dial: "113", label: "police", sources: [GOV_SI] },
	],
};

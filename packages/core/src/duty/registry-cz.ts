import { type DutyMarketInfo, source } from "./channels";

/*
 * Czechia. Since 1 January 2026 the health insurers, no longer the regions, organise the pharmacy
 * emergency service (lékárenská pohotovostní služba): an emergency pharmacy opens at least three
 * continuous hours between 17:00 and 23:00 on working days and between 15:00 and 20:00 at
 * weekends and on public holidays, and each insurer publishes its own list (VZP's, the largest,
 * by region). A region is the places' NUTS 3 code (`CZ042` Ústecký kraj).
 */

const VZP_NEWS = source(
	"https://www.vzp.cz/o-nas/aktuality/pravidla-pro-fungovani-pohotovosti-od-ledna-2026",
	"Všeobecná zdravotní pojišťovna ČR (VZP)",
);
const VZP_LIST = source(
	"https://pohotovosti.vzp.cz/seznam-pohotovosti/?queryKraj=&queryTyp=4",
	"Všeobecná zdravotní pojišťovna ČR (VZP)",
);
const VYHLASKA_380 = source("https://e-sbirka.gov.cz/eli/cz/sb/2025/380/2026-01-01", "e-Sbírka");
const USTECKY = source("https://www.kr-ustecky.cz/lekarska-pohotovostni-sluzba", "Ústecký kraj");
const ZZS_ZLIN = source(
	"https://www.zzszk.cz/jak-volat-zdravotnickou-zachrannou-sluzbu",
	"Zdravotnická záchranná služba Zlínského kraje",
);
const ZZS_MSK = source(
	"https://www.zzsmsk.cz/Default.aspx?subhref=jakNa155",
	"Zdravotnická záchranná služba Moravskoslezského kraje",
);

export const CZ_DUTY_INFO: DutyMarketInfo = {
	country: "CZ",
	systemSources: [VZP_NEWS, VYHLASKA_380],
	channels: [
		{ id: "cz-vzp", kind: "web", key: "vzpList", url: VZP_LIST.url, sources: [VZP_LIST, USTECKY] },
	],
	areas: [
		{
			id: "ustecky-kraj",
			regions: ["CZ042"],
			channels: [
				{
					id: "cz-ustecky-insurers",
					kind: "web",
					key: "insurersLists",
					name: USTECKY.publisher,
					url: USTECKY.url,
					sources: [USTECKY],
				},
			],
		},
	],
	notes: [{ key: "minimumHours", sources: [VYHLASKA_380] }],
	emergency: [
		{ number: "155", dial: "155", label: "medical", sources: [ZZS_ZLIN] },
		{ number: "112", dial: "112", label: "emergency", detail: "czech112", sources: [ZZS_MSK] },
	],
};

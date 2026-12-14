import { type DutyMarketInfo, source } from "./channels";

/*
 * Croatia. No national rota or authority designates the pharmacies on duty: the ministry's
 * rulebook (NN 106/2019, article 16) sets pharmacies' usual hours and lets them keep others, and
 * each local pharmacy institution names its own duty or round-the-clock pharmacies. The health
 * insurer's former list of duty pharmacies no longer opens, so the market has no channel of its
 * own; a county is its code (the places' department: `21` Grad Zagreb, `17` Splitsko-dalmatinska,
 * `13` Zadarska), and only the counties whose institution's page was verified have an entry.
 */

const NN_106_2019 = source(
	"https://narodne-novine.nn.hr/clanci/sluzbeni/2019_11_106_2129.html",
	"Narodne novine",
);
const ZAGREB_CITY = source("https://web1.zagreb.hr/en/dezurne-ljekarne/497", "Grad Zagreb");
const GLJZ = source(
	"https://www.gljz.hr/ljekarne/trg-bana-j-jelacica-3",
	"Gradska ljekarna Zagreb",
);
const SPLIT = source(
	"https://www.ljekarnasdz.hr/lokacije/sve-ljekarne/ljekarna/view/id/12",
	"Ljekarna Splitsko-dalmatinske županije",
);
const ZADAR = source("https://ljekarna-zadar.hr/lokacije/", "ZU Ljekarna Zadar");
const GOV_HR = source("https://gov.hr/hr/hitne-sluzbe/338", "gov.hr");

export const HR_DUTY_INFO: DutyMarketInfo = {
	country: "HR",
	systemSources: [NN_106_2019],
	channels: [],
	areas: [
		{
			id: "hr-county-21",
			departments: ["21"],
			channels: [
				{
					id: "hr-zagreb-city",
					kind: "web",
					key: "zagrebCity",
					url: ZAGREB_CITY.url,
					sources: [ZAGREB_CITY],
				},
				{ id: "hr-gljz", kind: "web", key: "gljz", url: GLJZ.url, sources: [GLJZ] },
			],
		},
		{
			id: "hr-county-17",
			departments: ["17"],
			channels: [
				{
					id: "hr-split-lucac",
					kind: "phone",
					key: "split",
					name: SPLIT.publisher,
					number: "021/533-188",
					dial: "+38521533188",
					url: SPLIT.url,
					sources: [SPLIT],
				},
			],
		},
		{
			id: "hr-county-13",
			departments: ["13"],
			channels: [
				{
					id: "hr-zadar-jadran",
					kind: "phone",
					key: "zadar",
					name: ZADAR.publisher,
					number: "023/211-743",
					dial: "+38523211743",
					url: ZADAR.url,
					sources: [ZADAR],
				},
			],
		},
	],
	notes: [],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [GOV_HR] },
		{ number: "194", dial: "194", label: "medical", sources: [GOV_HR] },
		{ number: "193", dial: "193", label: "fire", sources: [GOV_HR] },
	],
};

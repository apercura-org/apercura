import { type DutyMarketInfo, source } from "./channels";

/*
 * Slovakia. Pharmacies are on emergency duty (lekárenská pohotovostná služba) by rota: each
 * self-governing region (samosprávny kraj) organises it with the Slovak Chamber of Pharmacists, or
 * orders it when they do not agree (Act 362/2011, § 135), and publishes the schedule (rozpis) at
 * least a month ahead, for at least three months, with each date, hour and pharmacy. The regions'
 * shared portal e-VÚC publishes the monthly schedules district by district; hours differ by
 * district, many evening-only. Its schedules' links carry the month and the district: the market's
 * channel is the portal's page, and no district has an entry.
 */

const ACT_362_2011 = source(
	"https://static.slov-lex.sk/pdf/SK/ZZ/2011/362/ZZ_2011_362_20261101.pdf",
	"Slov-Lex",
);
const EVUC_SCHEDULE = source(
	"https://www.e-vuc.sk/lekarenska-pohotovost?ROK=2026&MESIAC=12&OKRES=SUBL01",
	"e-VÚC",
);
const EVUC_APS = source(
	"https://www.e-vuc.sk/e-vuc/pre-poskytovatelov-zdravotnej-starostlivosti/ambulantna-pohotovostna-sluzba.html?page_id=127277",
	"e-VÚC",
);
const ACT_577_2004 = source(
	"https://static.slov-lex.sk/pdf/SK/ZZ/2004/577/ZZ_2004_577_20260801.pdf",
	"Slov-Lex",
);
const SLOVENSKO_SK = source(
	"https://www.slovensko.sk/sk/zivotne-situacie/zivotna-situacia/_sluzby-poskytovane-prostrednic/",
	"Ústredný portál verejnej správy (slovensko.sk)",
);

export const SK_DUTY_INFO: DutyMarketInfo = {
	country: "SK",
	systemSources: [ACT_362_2011],
	channels: [
		{
			id: "sk-e-vuc",
			kind: "web",
			key: "eVuc",
			url: "https://www.e-vuc.sk/lekarenska-pohotovost",
			sources: [EVUC_SCHEDULE, ACT_362_2011],
		},
	],
	areas: [],
	notes: [
		{ key: "hoursVary", sources: [EVUC_SCHEDULE] },
		{ key: "outpatientService", sources: [EVUC_APS] },
		{ key: "fees", sources: [ACT_577_2004] },
	],
	emergency: [
		{ number: "155", dial: "155", label: "medical", sources: [SLOVENSKO_SK] },
		{ number: "112", dial: "112", label: "emergency", sources: [SLOVENSKO_SK] },
	],
};

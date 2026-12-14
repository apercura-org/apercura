import {
	type DutyArea,
	type DutyChannel,
	type DutyMarketInfo,
	type DutySource,
	source,
} from "./channels";

/*
 * United Kingdom. There is no national duty rota: health is devolved, and each nation arranges
 * evening, Sunday and bank-holiday cover its own way. In England the NHS can direct a pharmacy
 * to open on bank holidays (the local integrated care board's lists); in Wales pharmacies usually
 * take turns on Sundays, bank holidays and evenings, and the health boards publish the rotas; in
 * Scotland the health boards list the pharmacies open on public holidays; in Northern Ireland,
 * outside the cities and larger towns, the Business Services Organisation publishes Sunday and
 * public-holiday rotas by area. A place's department is its ONS local authority code (`E06…`,
 * `W06…`, `S12…`, `N09…`), its region an English region (`E12…`) or a nation (`W92000004`,
 * `S92000003`, `N92000002`). A health board or ICB whose page could not be opened has no entry.
 */

const NHS_REGULATIONS = source(
	"https://www.legislation.gov.uk/uksi/2013/349/schedule/4/paragraph/25",
	"legislation.gov.uk",
);
const WALES_FAQ = source("https://111.wales.nhs.uk/localservices/pharmacyfaq/", "NHS 111 Wales");
const WALES_LOCAL = source("https://111.wales.nhs.uk/localservices/", "NHS 111 Wales");
const NHS_AAA = source(
	"https://www.nhsaaa.net/services/services-a-z/healthhub/community-pharmacy/comunity-paharmacy-opening-times/",
	"NHS Ayrshire & Arran",
);
const NIDIRECT_PHARMACY = source(
	"https://www.nidirect.gov.uk/articles/community-pharmacists",
	"nidirect",
);
const NIDIRECT_GP = source("https://www.nidirect.gov.uk/articles/gp-out-hours-service", "nidirect");
const BSO = source(
	"https://bso.hscni.net/pharmacy-support-links/weekly-holiday-rotas/",
	"Business Services Organisation (BSO)",
);
const NHS_FIND = source(
	"https://www.nhs.uk/service-search/pharmacy/find-a-pharmacy",
	"NHS (nhs.uk)",
);
const NHS_111 = source(
	"https://www.nhs.uk/nhs-services/urgent-and-emergency-care-services/when-to-use-111/",
	"NHS (nhs.uk)",
);
const NHS_999 = source(
	"https://www.nhs.uk/nhs-services/urgent-and-emergency-care-services/when-to-call-999/",
	"NHS (nhs.uk)",
);
const NHS_EMERGENCY_SUPPLY = source(
	"https://www.nhs.uk/nhs-services/prescriptions/emergency-prescriptions/",
	"NHS (nhs.uk)",
);
const GOV_UK_112 = source(
	"https://www.gov.uk/guidance/999-and-112-the-uks-national-emergency-numbers",
	"GOV.UK",
);
const NHS_GGC = source(
	"https://www.nhsggc.scot/festive-public-holiday-dates/",
	"NHS Greater Glasgow and Clyde",
);
const NHS_LOTHIAN = source("https://services.nhslothian.scot/pharmacies/", "NHS Lothian");
const LSC_ICB = source(
	"https://www.lancashireandsouthcumbria.icb.nhs.uk/our-work/your-local-services/pharmacy/pharmacy-bank-holiday-opening-times",
	"Lancashire and South Cumbria Integrated Care Board",
);
const ABUHB = source(
	"https://abuhb.nhs.wales/news/news/accessing-medical-help-in-gwent-over-the-christmas-period/",
	"Aneurin Bevan University Health Board",
);

/** England's regions (the places' regions of England). */
const ENGLAND_REGIONS = [
	"E12000001",
	"E12000002",
	"E12000003",
	"E12000004",
	"E12000005",
	"E12000006",
	"E12000007",
	"E12000008",
	"E12000009",
];
const WALES = "W92000004";
const SCOTLAND = "S92000003";
const NORTHERN_IRELAND = "N92000002";

/** The holiday pharmacy page of a health board or ICB (`page`), for its local authorities. */
function board(id: string, departments: readonly string[], page: DutySource): DutyArea {
	const channel: DutyChannel = {
		id: `gb-${id}`,
		kind: "web",
		key: "healthBoard",
		name: page.publisher,
		url: page.url,
		sources: [page],
	};
	return { id, departments, channels: [channel] };
}

/** A GP out-of-hours number of a Northern Ireland area (`detail`), as nidirect gives it. */
const niOutOfHours = (number: string, dial: string, detail: string) =>
	({ number, dial, label: "outOfHours", detail, sources: [NIDIRECT_GP] }) as const;

export const GB_DUTY_INFO: DutyMarketInfo = {
	country: "GB",
	systemSources: [NHS_REGULATIONS, WALES_FAQ, NHS_AAA, NIDIRECT_PHARMACY],
	channels: [],
	areas: [
		{
			id: "england",
			regions: ENGLAND_REGIONS,
			prefixes: ["E"],
			channels: [
				{
					id: "gb-nhs-find",
					kind: "web",
					key: "findPharmacy",
					url: NHS_FIND.url,
					sources: [NHS_FIND],
				},
				{
					id: "gb-nhs-111",
					kind: "phone",
					key: "nhs111",
					number: "111",
					dial: "111",
					sources: [NHS_111],
				},
			],
			notes: [{ key: "englandEmergencySupply", sources: [NHS_EMERGENCY_SUPPLY] }],
			emergency: [{ number: "111", dial: "111", label: "advice", sources: [NHS_111] }],
		},
		board(
			"lancashire",
			// Blackburn with Darwen, Blackpool and Lancashire's twelve districts.
			[
				"E06000008",
				"E06000009",
				"E07000117",
				"E07000118",
				"E07000119",
				"E07000120",
				"E07000121",
				"E07000122",
				"E07000123",
				"E07000124",
				"E07000125",
				"E07000126",
				"E07000127",
				"E07000128",
			],
			LSC_ICB,
		),
		{
			id: "wales",
			regions: [WALES],
			channels: [
				{
					id: "gb-wales-111",
					kind: "web",
					key: "wales111",
					url: WALES_LOCAL.url,
					sources: [WALES_LOCAL],
				},
			],
			notes: [{ key: "walesEmergencySupply", sources: [WALES_FAQ] }],
			emergency: [{ number: "111", dial: "111", label: "advice", sources: [WALES_LOCAL] }],
		},
		// Gwent: Caerphilly, Blaenau Gwent, Torfaen, Monmouthshire and Newport.
		board("gwent", ["W06000018", "W06000019", "W06000020", "W06000021", "W06000022"], ABUHB),
		{
			id: "scotland",
			regions: [SCOTLAND],
			channels: [
				{
					id: "gb-nhs24",
					kind: "phone",
					key: "nhs24",
					number: "111",
					dial: "111",
					sources: [NHS_GGC, NHS_AAA],
				},
				{
					id: "gb-nhs-inform",
					kind: "phone",
					key: "nhsInform",
					number: "0800 22 44 88",
					dial: "+44800224488",
					sources: [NHS_GGC],
				},
			],
			notes: [{ key: "scotlandOutOfHours", sources: [NHS_GGC] }],
			emergency: [{ number: "111", dial: "111", label: "advice", sources: [NHS_GGC] }],
		},
		// East, North and South Ayrshire.
		board("ayrshire-arran", ["S12000008", "S12000021", "S12000028"], NHS_AAA),
		// City of Edinburgh, East Lothian, Midlothian and West Lothian.
		board("lothian", ["S12000036", "S12000010", "S12000019", "S12000040"], NHS_LOTHIAN),
		// Glasgow City, East and West Dunbartonshire, East Renfrewshire, Renfrewshire and Inverclyde.
		board(
			"greater-glasgow-clyde",
			["S12000049", "S12000045", "S12000039", "S12000011", "S12000038", "S12000018"],
			NHS_GGC,
		),
		{
			id: "northern-ireland",
			regions: [NORTHERN_IRELAND],
			channels: [
				{ id: "gb-bso-rotas", kind: "web", key: "bsoRotas", url: BSO.url, sources: [BSO] },
			],
			notes: [{ key: "niOutOfHours", sources: [NIDIRECT_GP] }],
			emergency: [
				niOutOfHours("028 9074 4447", "+442890744447", "belfastNorthWest"),
				niOutOfHours("028 9079 6220", "+442890796220", "belfastSouthEast"),
				niOutOfHours("028 9182 2344", "+442891822344", "ardsNorthDown"),
				niOutOfHours("028 9260 2204", "+442892602204", "lisburnDownpatrick"),
				niOutOfHours("028 2566 3500", "+442825663500", "dalriada"),
				niOutOfHours("028 3839 9201", "+442838399201", "southern"),
				niOutOfHours("028 7186 5195", "+442871865195", "western"),
			],
		},
	],
	notes: [],
	emergency: [
		{ number: "999", dial: "999", label: "emergency", sources: [NHS_999] },
		{ number: "112", dial: "112", label: "emergency", detail: "eu112", sources: [GOV_UK_112] },
	],
};

import { type DutyMarketInfo, source } from "./channels";

/*
 * Finland. There is no duty rota: pharmacies keep hours that secure access to medicines and
 * report them to the municipality, and Fimea may attach conditions on hours to a licence. No
 * authority designates a pharmacy for duty: the pharmacists' association's search gives each
 * pharmacy's hours, and 116117 (Päivystysapu) advises on sudden health problems everywhere but in
 * Åland, which has its own line. A region is the places' region (`21` Åland).
 */

const LAAKELAKI = source("https://www.finlex.fi/fi/lainsaadanto/1987/395", "Finlex");
const APTEEKKIHAKU = source(
	"https://www.apteekki.fi/apteekkihaku.html",
	"Suomen Apteekkariliitto (apteekki.fi)",
);
const PAIVYSTYSAPU = source("https://www.116117.fi/", "116117 Päivystysapu");
const AHS = source(
	"https://www.ahs.ax/nyheter/ahs-sjukvardsupplysning",
	"Ålands hälso- och sjukvård (ÅHS)",
);

/** Mainland Finland's regions: every region but Åland (`21`). */
const MAINLAND = [
	"01",
	"02",
	"04",
	"05",
	"06",
	"07",
	"08",
	"09",
	"10",
	"11",
	"12",
	"13",
	"14",
	"15",
	"16",
	"17",
	"18",
	"19",
];

export const FI_DUTY_INFO: DutyMarketInfo = {
	country: "FI",
	systemSources: [LAAKELAKI],
	channels: [
		{
			id: "fi-apteekkihaku",
			kind: "web",
			key: "apteekkihaku",
			url: APTEEKKIHAKU.url,
			sources: [APTEEKKIHAKU],
		},
	],
	areas: [
		{
			id: "mainland",
			regions: MAINLAND,
			emergency: [
				{
					number: "116117",
					dial: "116117",
					label: "advice",
					detail: "paivystysapu",
					sources: [PAIVYSTYSAPU],
				},
			],
		},
		{
			id: "aland",
			regions: ["21"],
			notes: [{ key: "alandNo116117", sources: [PAIVYSTYSAPU, AHS] }],
			emergency: [
				{
					number: "018 535 117",
					dial: "+35818535117",
					label: "advice",
					detail: "ahsAdvice",
					sources: [AHS],
				},
			],
		},
	],
	notes: [],
	emergency: [{ number: "112", dial: "112", label: "emergency", sources: [PAIVYSTYSAPU] }],
};

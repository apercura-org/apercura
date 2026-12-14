import { type DutyMarketInfo, source } from "./channels";

/*
 * Iceland. No rota and no pharmacy designated for duty: regulation 1340/2022 (article 25) sets
 * pharmacies' usual hours, as a rule 10:00 to 18:00 on weekdays, and a licence holder may keep
 * longer ones; where no pharmacy is open, a pharmacy may keep medicines with a doctor for the
 * hours it is closed (article 27). The health services' line 1700 answers round the clock for
 * urgent care, nationwide; in the capital area (the places' department `1`), Læknavaktin is the
 * out-of-hours GP service.
 */

const REG_1340_2022 = source(
	"https://adverts.stjornartidindi.is/B_nr_1340_2022.pdf",
	"Stjórnartíðindi",
);
const HEILSUVERA = source(
	"https://www.heilsuvera.is/efnisflokkar/fyrirbyggjandi/upplysingar-og-leidsogn-um-heilsugaesluna/",
	"Heilsuvera",
);
const ISLAND_IS = source("https://island.is/veikindi-leitad-til-laeknis", "Ísland.is");
const HEILSUGAESLAN = source("https://www.heilsugaeslan.is/", "Heilsugæsla höfuðborgarsvæðisins");

export const IS_DUTY_INFO: DutyMarketInfo = {
	country: "IS",
	systemSources: [REG_1340_2022],
	channels: [
		{
			id: "is-1700",
			kind: "phone",
			key: "line1700",
			number: "1700",
			dial: "1700",
			sources: [HEILSUVERA, ISLAND_IS, HEILSUGAESLAN],
		},
		{
			id: "is-heilsuvera-chat",
			kind: "web",
			key: "heilsuveraChat",
			url: HEILSUVERA.url,
			sources: [HEILSUVERA],
		},
	],
	areas: [
		{
			id: "is-capital-area",
			departments: ["1"],
			notes: [{ key: "laeknavaktin", sources: [HEILSUVERA] }],
		},
	],
	notes: [{ key: "doctorStock", sources: [REG_1340_2022] }],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [ISLAND_IS] },
		{ number: "1700", dial: "1700", label: "advice", sources: [HEILSUVERA, ISLAND_IS] },
	],
};

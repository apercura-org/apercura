import { type DutyMarketInfo, source } from "./channels";

/*
 * Estonia. There is no duty rota: pharmacies set their own hours and report them to the State
 * Agency of Medicines. Where a county has a pharmacy open 24 hours, every pharmacy in that county
 * displays its name and location. No authority lists the 24-hour pharmacies, and the agency's
 * pharmacy map has no opening hours: it is not a channel here.
 */

const MAARUS = source("https://www.riigiteataja.ee/akt/118062026014", "Riigi Teataja");
const HAIREKESKUS = source("https://www.112.ee/", "Häirekeskus");
const TERVISEKASSA_1220 = source(
	"https://tervisekassa.ee/perearsti-nouandetelefon-1220",
	"Tervisekassa",
);

export const EE_DUTY_INFO: DutyMarketInfo = {
	country: "EE",
	systemSources: [MAARUS],
	channels: [{ id: "ee-county-notice", kind: "notice", key: "countyNotice", sources: [MAARUS] }],
	areas: [],
	notes: [],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [HAIREKESKUS] },
		{
			number: "1220",
			dial: "1220",
			label: "advice",
			detail: "familyDoctorLine",
			sources: [TERVISEKASSA_1220],
		},
		{
			number: "+372 634 6630",
			dial: "+3726346630",
			label: "advice",
			detail: "familyDoctorLineAbroad",
			sources: [TERVISEKASSA_1220],
		},
	],
};

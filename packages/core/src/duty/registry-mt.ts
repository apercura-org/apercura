import { type DutyMarketInfo, source } from "./channels";

/*
 * Malta. The Medicines Authority issues the roster of the pharmacies open on Sundays, public
 * holidays and Saturdays: Malta and Gozo are split into nineteen numbered areas (18 and 19 are
 * Gozo) whose pharmacies take turns, and the Saturday rosters go by locality. Pharmacies open on
 * the days and times the Licensing Authority orders, and a closed pharmacy posts the open one of
 * its district. No night rota and no phone line for the roster were found: none is here.
 */

const ROSTER = source("https://medicinesauthority.gov.mt/pharmacyroster", "Medicines Authority");
const ROSTER_2026 = source("https://medicinesauthority.gov.mt/roster2026", "Medicines Authority");
const SL_458_16 = source("https://legislation.mt/eli/sl/458.16/eng/pdf", "Legislation Malta");
const PHC_TELEMEDICINE = source(
	"https://primaryhealthcare.gov.mt/en/telemedicine/",
	"Primary HealthCare",
);
const PHC_HOURS = source(
	"https://primaryhealthcare.gov.mt/en/faqs/opening-hours-and-locations/",
	"Primary HealthCare",
);

export const MT_DUTY_INFO: DutyMarketInfo = {
	country: "MT",
	systemSources: [ROSTER, ROSTER_2026, SL_458_16],
	channels: [
		{
			id: "mt-roster",
			kind: "web",
			key: "roster",
			url: ROSTER.url,
			sources: [ROSTER, ROSTER_2026],
		},
		{ id: "mt-notice", kind: "notice", key: "notice", sources: [SL_458_16] },
	],
	areas: [],
	notes: [{ key: "healthCentres", sources: [PHC_HOURS] }],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [PHC_TELEMEDICINE] },
		{
			number: "1400",
			dial: "1400",
			label: "advice",
			detail: "notSure",
			sources: [PHC_TELEMEDICINE],
		},
		{
			number: "21231231",
			dial: "+35621231231",
			label: "outOfHours",
			detail: "telemedicine",
			sources: [PHC_TELEMEDICINE, PHC_HOURS],
		},
		{
			number: "21222444",
			dial: "+35621222444",
			label: "outOfHours",
			detail: "telemedicine",
			sources: [PHC_TELEMEDICINE],
		},
	],
};

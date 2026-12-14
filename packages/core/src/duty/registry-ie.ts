import { type DutyMarketInfo, source } from "./channels";

/*
 * Ireland. No official page describes a rota of pharmacies on duty: out of hours, care runs
 * through the local GP out-of-hours services (co-operatives), which your own GP's recorded message
 * gives. The HSE's service finder and its list of out-of-hours numbers could not be opened, so
 * neither is a channel here, nor any co-operative's number.
 */

const CITIZENS_OVERVIEW = source(
	"https://www.citizensinformation.ie/en/health/health-overview/",
	"Citizens Information",
);
const CITIZENS_EMERGENCY = source(
	"https://www.citizensinformation.ie/en/health/health-system/emergency-health-services-in-ireland/",
	"Citizens Information",
);
const CITIZENS_GP_OOH = source(
	"https://www.citizensinformation.ie/en/health/health-services/gp-and-hospital-services/gp-out-of-hours-service/",
	"Citizens Information",
);
const PSI = source(
	"https://www.psi.ie/practice-supports/practice-updates-and-learnings/advice-emergency-supply",
	"Pharmaceutical Society of Ireland (PSI)",
);
const IE_112 = source("https://112.ie/common-questions/", "112.ie");

export const IE_DUTY_INFO: DutyMarketInfo = {
	country: "IE",
	systemSources: [CITIZENS_OVERVIEW, CITIZENS_EMERGENCY],
	channels: [
		{ id: "ie-gp-out-of-hours", kind: "phone", key: "gpOutOfHours", sources: [CITIZENS_GP_OOH] },
	],
	areas: [],
	notes: [
		{ key: "gpOutOfHoursFees", sources: [CITIZENS_GP_OOH] },
		{ key: "emergencySupply", sources: [PSI] },
	],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [IE_112, CITIZENS_EMERGENCY] },
		{ number: "999", dial: "999", label: "emergency", sources: [IE_112, CITIZENS_EMERGENCY] },
	],
};

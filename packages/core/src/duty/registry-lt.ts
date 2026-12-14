import { type DutyMarketInfo, source } from "./channels";

/*
 * Lithuania. No rota and no pharmacy designated for duty by an authority: the rules of good
 * pharmacy practice (order V-494 of the Ministry of Health, point 51.3) require every pharmacy to
 * display at its entrance the name, address and phone number of the nearest pharmacy open round
 * the clock. No official online finder of pharmacies on duty exists; 112 answers for the police,
 * emergency medical aid, fire and rescue.
 */

const GPP_ORDER = source(
	"https://e-seimas.lrs.lt/portal/legalAct/lt/TAD/TAIS.300204/asr",
	"Lietuvos Respublikos Seimas (e-seimas.lrs.lt)",
);
const LT_112 = source("https://www.112.lt/", "Bendrasis pagalbos centras (112.lt)");

export const LT_DUTY_INFO: DutyMarketInfo = {
	country: "LT",
	systemSources: [GPP_ORDER],
	channels: [{ id: "lt-notice", kind: "notice", key: "notice", sources: [GPP_ORDER] }],
	areas: [],
	notes: [],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", detail: "fourServices", sources: [LT_112] },
	],
};

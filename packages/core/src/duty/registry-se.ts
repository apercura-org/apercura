import { type DutyMarketInfo, source } from "./channels";

/*
 * Sweden. No rota and no pharmacy designated for duty: each pharmacy's licence holder decides
 * where it opens and what hours it keeps (the only legal requirement on hours is a condition of
 * the rural-pharmacy grant, per the Dental and Pharmaceutical Benefits Agency's 2023 report). No
 * official finder of pharmacies open at night exists; 1177, the healthcare advice line, answers
 * round the clock. In Stockholm county (the places' department `01`), Södersjukhuset, a Region
 * Stockholm hospital, names the late-opening pharmacies it refers patients to: a referral, not a
 * designation.
 */

const TLV = source(
	"https://www.tlv.se/download/18.36ee6fe218c8adcaa227f01b/1704182347630/Starkt_formaga_p%C3%A5_apoteksmarknaden-slutrapport_2023.pdf",
	"Tandvårds- och läkemedelsförmånsverket (TLV)",
);
const REGION_STOCKHOLM_1177 = source(
	"https://www.regionstockholm.se/halsa-sjukvard/sjukvard-och-tandvard/1177-sjukvardsradgivning/",
	"Region Stockholm",
);
const SOS_ALARM = source("https://www.sosalarm.se/112/", "SOS Alarm");
const SODERSJUKHUSET = source(
	"https://www.sodersjukhuset.se/besoka-sjukhuset/praktisk-information-A-till-O/apotek/",
	"Södersjukhuset",
);

export const SE_DUTY_INFO: DutyMarketInfo = {
	country: "SE",
	systemSources: [TLV],
	channels: [
		{
			id: "se-1177",
			kind: "phone",
			key: "healthAdvice",
			number: "1177",
			dial: "1177",
			sources: [REGION_STOCKHOLM_1177],
		},
	],
	areas: [
		{
			id: "se-county-01",
			departments: ["01"],
			channels: [
				{
					id: "se-sodersjukhuset",
					kind: "web",
					key: "hospitalReferral",
					name: SODERSJUKHUSET.publisher,
					url: SODERSJUKHUSET.url,
					sources: [SODERSJUKHUSET],
				},
			],
		},
	],
	notes: [],
	emergency: [
		{ number: "112", dial: "112", label: "emergency", sources: [SOS_ALARM] },
		{ number: "1177", dial: "1177", label: "advice", sources: [SOS_ALARM, REGION_STOCKHOLM_1177] },
	],
};

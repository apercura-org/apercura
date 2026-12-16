import "server-only";
import type { VoiceLanguage, VoiceSentences } from "@apercura/core/voice";
import { createTranslator } from "next-intl";
import { messagesFor } from "~/i18n/catalogs";
import { slotParts, slotTime } from "~/lib/slot-format";

/**
 * The sentences the server speaks itself, in the language of the call. Times are the practice's.
 * `keptDays` is said at the start when the practice keeps the transcript: the caller may prefer
 * to hang up.
 */
export function voiceSentences(input: {
	language: VoiceLanguage;
	practiceName: string;
	timeZone: string;
	keptDays: number | null;
}): VoiceSentences {
	const { language, timeZone } = input;
	const t = createTranslator({
		locale: language,
		messages: messagesFor(language),
		namespace: "VoiceAssistant.spoken",
	});
	const when = (startsAt: string) => {
		const parts = slotParts(Date.parse(startsAt), timeZone, language);
		return { date: parts.dateNoYear, time: slotTime(parts) };
	};
	// One digit at a time: "four, eight", never "forty-eight thousand".
	const digits = (code: string) => [...code].join(", ");
	return {
		opening: [
			t("opening", { practice: input.practiceName }),
			input.keptDays === null ? null : t("kept", { days: input.keptDays }),
			t("ask"),
		]
			.filter((sentence) => sentence !== null)
			.join(" "),
		emergency: t("emergency"),
		limit: t("limit"),
		unavailable: t("unavailable"),
		cannotAnswer: t("cannotAnswer"),
		repeat: t("repeat"),
		failedTransfer: t("failedTransfer"),
		failed: t("failed"),
		late: t("late"),
		dictate: t("dictate"),
		dictated: t("dictated"),
		dictatedBy: t("dictatedBy"),
		transferring: t("transferring"),
		goodbye: t("goodbye"),
		readBack: (time) =>
			t("readBack", {
				patient: time.patient,
				type: time.type,
				place: time.place,
				...when(time.startsAt),
			}),
		booked: ({ startsAt, pending, code }) =>
			[
				t(pending ? "requested" : "booked", when(startsAt)),
				code === null ? null : t("code", { code: digits(code) }),
				t("anythingElse"),
			]
				.filter((sentence) => sentence !== null)
				.join(" "),
		cancelled: (startsAt) => `${t("cancelled", when(startsAt))} ${t("anythingElse")}`,
		messageTaken: `${t("messageTaken")} ${t("anythingElse")}`,
		homeVisitTaken: `${t("homeVisitTaken")} ${t("anythingElse")}`,
	};
}

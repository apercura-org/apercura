import { toGsm7 } from "@apercura/core/sms";
import { createTranslator } from "next-intl";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { slotParts, slotTime } from "~/lib/slot-format";
import { SMS_LIMITS } from "./config";

/** The practice's name, cut at a word when it would take the room of the link. */
function shortName(name: string): string {
	const whole = name.replace(/\s+/g, " ").trim();
	if (whole.length <= SMS_LIMITS.nameLength) return whole;
	const cut = whole.slice(0, SMS_LIMITS.nameLength - 2);
	return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : undefined)}...`;
}

/**
 * The reminder: date, time, practice and link, in the patient's language. A text message shows on a
 * locked screen and stays in two operators' records, so it says nothing of the reason, the
 * specialty or the patient. One held by video says so: the practice's name alone would send the
 * patient there. Nothing may follow the link: some phones would take it for its end.
 */
export function reminderText(input: {
	startsAtMs: number;
	timeZone: string;
	locale: Locale;
	practiceName: string;
	byVideo: boolean;
	link: string;
}): string {
	const t = createTranslator({
		locale: input.locale,
		messages: messagesFor(input.locale),
		namespace: "Sms.text",
	});
	const parts = slotParts(input.startsAtMs, input.timeZone, input.locale);
	return toGsm7(
		t(input.byVideo ? "videoReminder" : "reminder", {
			date: parts.dayLabel,
			time: slotTime(parts),
			practice: shortName(input.practiceName),
			link: input.link,
		}),
	);
}

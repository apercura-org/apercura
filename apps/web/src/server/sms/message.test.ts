import { smsLength } from "@apercura/core/sms";
import { describe, expect, it } from "vitest";
import type { Locale } from "~/i18n/locales";
import { reminderText } from "./message";

/** The five languages of France's pages, and how each says that nobody has to go anywhere. */
const BY_VIDEO: [Locale, RegExp][] = [
	["fr", /RDV en vidéo/],
	["en", /by video/],
	["de", /Videotermin/],
	["es", /por video/],
	["it", /in video/],
];

describe("the reminder of an appointment held by video", () => {
	const text = (locale: Locale, byVideo: boolean) =>
		reminderText({
			// A Wednesday in September: the longest names of a day and a month.
			startsAtMs: Date.parse("2027-09-22T12:30:00Z"),
			timeZone: "Europe/Paris",
			locale,
			practiceName: "Cabinet Exemple",
			byVideo,
			link: `https://apercura.org/${locale}/rdv#t=${"x".repeat(43)}`,
		});

	it.each(BY_VIDEO)("says so in one part (%s)", (locale, says) => {
		expect(text(locale, true)).toMatch(says);
		expect(smsLength(text(locale, true))).toMatchObject({ encoding: "gsm7", segments: 1 });
		expect(text(locale, false)).not.toMatch(says);
	});
});

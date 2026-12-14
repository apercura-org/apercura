import { DUTY_MARKETS } from "@apercura/core/duty";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { placeText } from "~/lib/places";
import { TITLE_MAX } from "~/lib/seo";
import { type DutyContext, dutyMetadata } from "./duty-page";
import type { DutyEntry } from "./queries/duty";

vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));

const market = DUTY_MARKETS.CY;
if (!market) throw new Error("Cyprus has a rota");

const at = (iso: string): DutyContext => ({
	locale: "el-CY",
	country: "CY",
	market,
	now: Date.parse(iso),
	day: iso.slice(0, 10),
});

/** A synthetic slot: only its times matter to the metadata. */
const slot = (starts: string, ends: string) =>
	({ startsAt: Date.parse(starts), endsAt: Date.parse(ends) }) as DutyEntry;

const HREF = {
	pathname: "/pharmacie-de-garde/[dept]",
	params: { dept: "eparchia-lefkosias" },
} as const;

describe("the metadata of a page of on-duty pharmacies", () => {
	it("is indexed with a pharmacy on duty in the days shown, its canonical the page's own", async () => {
		const metadata = await dutyMetadata({
			context: at("2026-12-14T16:00:00Z"),
			href: HREF,
			place: placeText("Επαρχία Λευκωσίας", "el-CY"),
			data: {
				entries: [slot("2026-12-16T11:30:00Z", "2026-12-16T20:00:00Z")],
				fetchedAt: "2026-12-14T15:00:00.000Z",
			},
		});
		expect(metadata.robots).toMatchObject({ index: true });
		expect(String(metadata.alternates?.canonical)).toMatch(
			/\/cy\/diimerevonta-farmakeia\/eparchia-lefkosias$/,
		);
		expect(String(metadata.title)).toBe("Διημερεύοντα φαρμακεία: Επαρχία Λευκωσίας · Apercura");
		expect(String(metadata.title).length).toBeLessThanOrEqual(TITLE_MAX);
		expect(String(metadata.description).length).toBeLessThanOrEqual(155);
	});

	it("is not indexed without a duty in the days shown", async () => {
		for (const entries of [
			[],
			// Over before now; and beyond the last day shown (Monday 14 to Sunday 20 December).
			[
				slot("2026-12-13T11:30:00Z", "2026-12-13T20:00:00Z"),
				slot("2026-12-21T11:30:00Z", "2026-12-21T20:00:00Z"),
			],
		]) {
			const metadata = await dutyMetadata({
				context: at("2026-12-14T16:00:00Z"),
				href: HREF,
				place: placeText("Επαρχία Λευκωσίας", "el-CY"),
				data: { entries, fetchedAt: null },
			});
			expect(metadata.robots).toMatchObject({ index: false });
			// No hreflang set on a page that is not indexed.
			expect(metadata.alternates?.languages).toBeUndefined();
		}
	});

	it("keeps a long place's title within what a result shows", async () => {
		const metadata = await dutyMetadata({
			context: at("2026-12-14T16:00:00Z"),
			href: HREF,
			place: placeText("Κοινότητα Αγίου Αμβροσίου Κερύνειας Παραδείγματος Δοκιμής", "el-CY"),
			shortPlace: placeText("Αγίου Αμβροσίου", "el-CY"),
			data: { entries: [], fetchedAt: null },
		});
		expect(String(metadata.title).length).toBeLessThanOrEqual(TITLE_MAX);
	});
});

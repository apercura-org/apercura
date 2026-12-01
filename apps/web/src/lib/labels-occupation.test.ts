import { isLtListingSlug, isLvListingSlug } from "@apercura/core/taxonomy";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messagesFor } from "~/i18n/catalogs";
import type { Locale } from "~/i18n/locales";
import { getTaxonomyLabels } from "./labels";

vi.mock("next-intl/server", () => ({
	getTranslations: async ({ locale, namespace }: { locale: Locale; namespace: string }) =>
		createTranslator({ locale, messages: messagesFor(locale), namespace: namespace as never }),
}));

describe("what one institution is, in its title and badge", () => {
	it("is its kind in the singular in Latvia, its listing being plural (#284)", async () => {
		const labels = await getTaxonomyLabels("lv-LV");
		expect(labels.listing("slimnicas")).toBe("Slimnīcas");
		expect(labels.occupation("slimnicas")).toBe("Slimnīca");
		expect(labels.occupation("aptiekas")).toBe("Aptieka");
		expect(labels.occupation("gimenes-arstu-prakses")).toBe("Ģimenes ārsta prakse");
	});

	it("is its kind in the singular in Lithuania, its listing being plural (#284)", async () => {
		const labels = await getTaxonomyLabels("lt-LT");
		expect(labels.listing("ligonines")).toBe("Ligoninės");
		expect(labels.occupation("ligonines")).toBe("Ligoninė");
		expect(labels.occupation("odontologijos-klinikos")).toBe("Odontologijos klinika");
	});

	it("is singular for every Latvian and Lithuanian listing", async () => {
		const markets = [
			["lv-LV", isLvListingSlug],
			["lt-LT", isLtListingSlug],
		] as const;
		for (const [locale, isListing] of markets) {
			const labels = await getTaxonomyLabels(locale);
			const messages = messagesFor(locale) as unknown as {
				taxonomy: { profession: Record<string, string>; listing: Record<string, string> };
			};
			const listings = Object.keys(messages.taxonomy.listing).filter(isListing);
			expect(listings.length).toBeGreaterThan(0);
			for (const slug of listings) {
				expect(labels.occupation(slug), `${locale} ${slug}`).toBe(
					messages.taxonomy.profession[slug],
				);
			}
		}
	});
});

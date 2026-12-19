import { REGISTRY_CACHE_TAG, SITEMAP_CACHE_TAG } from "@apercura/core/revalidation";
import { describe, expect, it } from "vitest";
import { cacheTags, revalidationProfile } from "./cache-tags";

describe("cache tags", () => {
	it("are the tags the import sends, coarse ones included (#97)", () => {
		// packages/etl/src/outbox.ts derives `{kind}:*` from the precise tags and sends `sitemap`.
		expect(cacheTags.sitemap).toBe(SITEMAP_CACHE_TAG);
		expect(cacheTags.coarse).toEqual({
			practitioner: `${cacheTags.practitioner(12).split(":")[0]}:*`,
			listing: `${cacheTags.listing("cardiologue", 75).split(":")[0]}:*`,
			site: `${cacheTags.site(3).split(":")[0]}:*`,
			place: `${cacheTags.place(75).split(":")[0]}:*`,
			market: `${cacheTags.market("NL").split(":")[0]}:*`,
			hub: `${cacheTags.hub(75).split(":")[0]}:*`,
			duty: `${cacheTags.duty("CY", 12).split(":")[0]}:*`,
		});
	});

	it("scope a market's and a place's summaries as the import derives them (#275)", () => {
		// packages/etl/src/outbox.ts (`enqueueScopeTags`): 'market:' || lower(country), 'hub:' || id.
		expect(cacheTags.market("NL")).toBe("market:nl");
		expect(cacheTags.market("be")).toBe("market:be");
		expect(cacheTags.hub(42)).toBe("hub:42");
	});

	it("name the pharmacies on duty as the duty refresh queues them", () => {
		// packages/etl/src/duty/run-duty.ts: `dutyCacheTag(country)` and `dutyCacheTag(country, id)`.
		expect(cacheTags.duty("CY")).toBe("duty:cy");
		expect(cacheTags.duty("CY", 12)).toBe("duty:cy:12");
	});

	it("expire the sitemaps, the duty and the absences at once, pages stale-while-revalidate", () => {
		expect(revalidationProfile(cacheTags.sitemap)).toEqual({ expire: 0 });
		expect(revalidationProfile(REGISTRY_CACHE_TAG)).toEqual({ expire: 0 });
		expect(revalidationProfile(cacheTags.duty("CY"))).toEqual({ expire: 0 });
		expect(revalidationProfile(cacheTags.duty("CY", 12))).toEqual({ expire: 0 });
		expect(revalidationProfile(cacheTags.coarse.duty)).toEqual({ expire: 0 });
		expect(revalidationProfile(cacheTags.schedule(12))).toEqual({ expire: 0 });
		expect(revalidationProfile(cacheTags.announcements(12))).toEqual({ expire: 0 });
		for (const tag of [
			...Object.values(cacheTags.coarse).filter((tag) => tag !== cacheTags.coarse.duty),
			cacheTags.practitioner(12),
			cacheTags.listing("medecin-generaliste", null),
		]) {
			expect(revalidationProfile(tag)).toBe("max");
		}
	});
});

import {
	dutyCacheTag,
	isDutyCacheTag,
	REGISTRY_CACHE_TAG,
	SITEMAP_CACHE_TAG,
} from "@apercura/core/revalidation";

const SCHEDULE_TAG_PREFIX = "schedule:";
const ANNOUNCEMENTS_TAG_PREFIX = "announcements:";

/**
 * Cache tags shared with the import (`packages/etl`), which enqueues them in
 * `directory.invalidation_outbox` and sends them to `/api/revalidate`.
 *
 * Above 20,000 changes the import sends the coarse `{kind}:*` tags instead,
 * so every cached query tags itself with both the precise and the coarse tag.
 */
export const cacheTags = {
	practitioner: (id: number) => `practitioner:${id}`,
	/**
	 * Same key as `directory.landing_pages.key`: `{listing slug}:{place id | country}`,
	 * the country lowercase for a market-wide listing (`cardiologue:fr`, `kardiologie:at`).
	 */
	listing: (listingSlug: string, placeId: number | null, country = "FR") =>
		`listing:${listingSlug}:${placeId ?? country.toLowerCase()}`,
	site: (id: number) => `site:${id}`,
	place: (id: number) => `place:${id}`,
	/**
	 * A market's summaries (home figures, directory index): the import derives it from the
	 * listing, place, site and practitioner tags of the market it changed (#275), so one market's
	 * import never expires another's. Lowercase, as in `listing:kardiologie:at`.
	 */
	market: (country: string) => `market:${country.toLowerCase()}`,
	/**
	 * A place hub: the import derives it from the listing tags of the place and from the place's
	 * own changes, and those of its communes for a department (#275).
	 */
	hub: (placeId: number) => `hub:${placeId}`,
	/**
	 * The pharmacies on duty (`directory.pharmacy_duty`, `etl:duty` every hour): a market's
	 * (`duty:cy`), or a place's (`duty:cy:12`), queued when the slots of that place, or of a
	 * commune of that department, changed.
	 */
	duty: (country: string, placeId?: number | null) => dutyCacheTag(country, placeId),
	/**
	 * What a practitioner's owner states about their presence (`getPractitionerSchedule`,
	 * `getResultSchedules`): the app expires it on an owner's edit, `jobs:tick absences` on the day
	 * an absence is announced, starts or ends, and `jobs:tick new-patients` when a statement about
	 * new patients goes. The import never sends it.
	 */
	schedule: (practitionerId: number) => `${SCHEDULE_TAG_PREFIX}${practitionerId}`,
	/**
	 * A practitioner's announcements (`getPractitionerAnnouncements`): the app expires it on an
	 * edit, `jobs:tick announcements` on the day one starts and the day after one ends. The import
	 * never sends it.
	 */
	announcements: (practitionerId: number) => `${ANNOUNCEMENTS_TAG_PREFIX}${practitionerId}`,
	/** The facts of a territory's page: the app expires it when an administrator changes its places. */
	territory: (id: string) => `territory:${id}`,
	/**
	 * Every sitemap query: expired when the app changes what is indexable, and sent by the
	 * import with any change.
	 */
	sitemap: SITEMAP_CACHE_TAG,
	coarse: {
		practitioner: "practitioner:*",
		listing: "listing:*",
		site: "site:*",
		place: "place:*",
		market: "market:*",
		hub: "hub:*",
		duty: "duty:*",
	},
} as const;

/**
 * How `/api/revalidate` expires a tag. Pages and their data are marked stale (`max`): the
 * next visitor (or the cache warm-up) gets the old copy once and triggers the render, so an
 * import that touches 400,000 pages never makes every visitor wait. The sitemaps are expired
 * at once (`expire: 0`): the next request reads the new data. A crawler rarely comes back
 * for them, and the copy it would get otherwise is the one from before the import. So are the
 * pharmacies on duty: an old copy would send someone to a pharmacy that is closed tonight, and
 * a practitioner's absences and announcements, for the same reason.
 */
export function revalidationProfile(tag: string): "max" | { expire: number } {
	return tag === cacheTags.sitemap ||
		tag === REGISTRY_CACHE_TAG ||
		isDutyCacheTag(tag) ||
		tag.startsWith(SCHEDULE_TAG_PREFIX) ||
		tag.startsWith(ANNOUNCEMENTS_TAG_PREFIX)
		? { expire: 0 }
		: "max";
}

import { croatia } from "@apercura/core/country";
import {
	HR_PROFESSIONS,
	isFrEstablishmentListingSlug,
	isHrFacilityListingSlug,
	isHrListingSlug,
	isListingSlug,
} from "@apercura/core/taxonomy";
import type { MarketCountry } from "~/i18n/locales";
import { asOfDate } from "~/lib/source-dates";

/*
 * Croatia lists doctors and institutions side by side (#250, #251): the catalogs' listing texts
 * count doctors ("# liječnika s ordinacijom"), which an institutions' listing (pharmacies,
 * hospitals, laboratories, polyclinics, home nursing) must not say of a pharmacy (#292). Its
 * own texts are under `Listing.croatian`: the same keys, worded for institutions, and a count of
 * pages for what mixes both (a place's links and tiles).
 */

/** The `Listing` keys that count a listing's pages, which `Listing.croatian` words for institutions. */
const INSTITUTION_KEYS: ReadonlySet<string> = new Set([
	"count",
	"metaTitle",
	"metaDescription",
	"metaDescriptionPage",
	"metaDescriptionPageRange",
	"lead",
	"practitionersHeading",
	"hubMetaTitle",
	"hubMetaDescription",
	"hubLead",
	"departmentsIntro",
	"columns.practitioner",
]);

// biome-ignore lint/suspicious/noExplicitAny: next-intl's translators type their keys strictly.
type Translator = (key: any, values?: any) => string;

/**
 * France's establishments' listings (#323: pharmacies, EHPAD, laboratories…) count establishments
 * from FINESS+, not practitioners of the national register: the same keys under
 * `Listing.establishments`, and the source of their facts.
 */
const ESTABLISHMENT_KEYS: ReadonlySet<string> = new Set([...INSTITUTION_KEYS, "facts.sources"]);

/**
 * The `Listing` translator for a listing: an institutions' listing of Croatia reads the keys that
 * count its pages under `Listing.croatian` ("# ustanova"), an establishments' listing of France
 * under `Listing.establishments` ("# établissements"); any other listing reads `t` itself.
 */
export function forListing<T extends Translator>(t: T, listingSlug: string | null | undefined): T {
	const [prefix, keys] = isHrFacilityListingSlug(listingSlug)
		? ["croatian", INSTITUTION_KEYS]
		: isFrEstablishmentListingSlug(listingSlug)
			? ["establishments", ESTABLISHMENT_KEYS]
			: [null, null];
	if (!prefix || !keys) return t;
	return new Proxy(t, {
		apply: (target, self, [key, ...rest]: [string, ...unknown[]]) =>
			Reflect.apply(target, self, [keys.has(key) ? `${prefix}.${key}` : key, ...rest]),
	});
}

/**
 * The count of a link or tile of a list that mixes listings and places (`Listing` translator):
 * a listing's (its key, a listing slug) in its own words; in Croatia, a place's, which holds
 * doctors and institutions, as pages ("# stranica"); in France, which lists practitioners and
 * establishments (#323), as pages too ("# fiches"); elsewhere `Listing.count`.
 */
export function mixedCount(t: Translator, country: MarketCountry) {
	return (value: number, key?: string | number): string => {
		if (country === "FR") {
			if (typeof key === "string" && isListingSlug(key)) {
				return forListing(t, key)("count", { count: value });
			}
			return t("establishments.pages", { count: value });
		}
		if (country !== "HR") return t("count", { count: value });
		if (typeof key === "string" && isHrListingSlug(key)) {
			return forListing(t, key)("count", { count: value });
		}
		return t("croatian.pages", { count: value });
	};
}

/** The HZZO list each Croatian listing comes from (`obiteljska-medicina` → `hr-hzzo-opca`). */
const LIST_OF_PROFESSION: Readonly<Record<string, string>> = {
	HR_FAMILY_DOCTOR: "hr-hzzo-opca",
	HR_PAEDIATRICIAN: "hr-hzzo-ped",
	HR_GYNAECOLOGIST: "hr-hzzo-gin",
	HR_DENTIST: "hr-hzzo-dent",
	HR_POLYCLINIC: "hr-hzzo-skzz",
	HR_SPECIALIST_PRACTICE: "hr-hzzo-skzz",
	HR_HEALTH_CENTRE: "hr-hzzo-skzz",
	HR_PUBLIC_HEALTH_INSTITUTE: "hr-hzzo-skzz",
	HR_HOME_PHYSIOTHERAPY: "hr-hzzo-skzz",
	HR_HOME_NURSING: "hr-hzzo-njega",
	HR_LABORATORY: "hr-hzzo-lab",
	HR_PHARMACY: "hr-hzzo-ljekarne",
	HR_PHARMACY_DEPOT: "hr-hzzo-ljekarne",
	HR_HOSPITAL: "hr-hzzo-bolnice",
};

/** The HZZO lists a Croatian listing's pages come from (`ljekarne` → `["hr-hzzo-ljekarne"]`). */
export function croatianListsOfListing(listingSlug: string): string[] {
	return [
		...new Set(
			Object.entries(HR_PROFESSIONS)
				.filter(([, profession]) => profession.slug === listingSlug)
				.map(([code]) => LIST_OF_PROFESSION[code])
				.filter((id): id is string => Boolean(id)),
		),
	];
}

/**
 * The date of each HZZO list among `sources` (`directory.etl_runs.files` of the last Croatian
 * import, by source id: `dates`), lists of one date together, oldest first.
 */
export function croatianListDates(
	sources: readonly (string | null | undefined)[],
	dates: Readonly<Record<string, string>>,
): { date: string; lists: string[] }[] {
	const byDate = new Map<string, string[]>();
	for (const id of new Set(sources)) {
		const date = id?.startsWith("hr-hzzo-") ? dates[id]?.slice(0, 10) : undefined;
		if (!id || !date) continue;
		byDate.set(date, [...(byDate.get(date) ?? []), id]);
	}
	return [...byDate]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([date, lists]) => ({ date, lists }));
}

/**
 * The date of the data of each HZZO list a page or listing comes from, in the `Institutional`
 * translator's words ("Popis ugovorenih ljekarni u RH: stanje 28. rujna 2023."): what it prints
 * beside the day of the import, so a list of 2023 never reads as this week's. Null without a
 * dated list.
 */
export function croatianSourceDates(
	t: Translator,
	locale: string,
	sources: readonly (string | null | undefined)[],
	dates: Readonly<Record<string, string>>,
): string | null {
	const groups = croatianListDates(sources, dates);
	if (groups.length === 0) return null;
	const join = new Intl.ListFormat(locale, { style: "long", type: "conjunction" });
	const nameOf = (id: string) =>
		croatia.registries.find((registry) => registry.id === id)?.name ?? id;
	return groups
		.map(({ date, lists }) =>
			t("sourceDates.item", {
				sources: join.format(lists.map(nameOf)),
				value: t("sourceDates.asOf", { date: asOfDate(date, locale) }),
			}),
		)
		.join("; ");
}

import { type LanguageSlugs, languageSlugs } from "@apercura/core";
import { isBeListingSlug, isChListingSlug } from "@apercura/core/taxonomy";
import { LOCALE_PREFIXES, LOCALES, type Locale, marketOf } from "~/i18n/locales";
import { routing } from "~/i18n/routing";

/*
 * Each language of a market of several languages writes its listing and place slugs in that
 * language (#262, `@apercura/core`'s `languageSlugs`): `/ch/apotheke/genf`,
 * `/ch-fr/pharmacies/geneve`, `/ch-it/farmacie/ginevra`; `/be/woonzorgcentra/luik`,
 * `/be-fr/maisons-de-repos/liege`. The pages, the read models and the route's params keep the
 * stored slugs (`apotheke`, `geneve`, `woonzorgcentra`, `liege`), so the slugs are a function of
 * the public path alone, as Croatia's institution segment is (~/lib/institution-path):
 * - every link, canonical URL, hreflang alternate, sitemap entry and search redirect is written
 *   with the language's slugs (`localizedSlugPath`, applied by `~/i18n/navigation` and the
 *   sitemaps);
 * - a request with the language's slugs is served at the stored ones (`storedSlugPath`, read by
 *   the proxy, a rewrite: the address stays);
 * - a request with a stored slug the language writes otherwise moves there for good
 *   (`slugMove`, 308), the case and the market's old prefix included, in one hop.
 */

/** The listing slugs of a market, which decide that a path is a listing's. */
const LISTING_SLUG_OF_MARKET: Readonly<Record<string, (slug: string) => boolean>> = {
	CH: isChListingSlug,
	BE: isBeListingSlug,
};

type LocaleSlugs = {
	slugs: LanguageSlugs;
	isListing: (slug: string) => boolean;
	/** The directory's first segment in the locale (`annuaire`, `verzeichnis`, `elenco`). */
	directory: string;
};

const DIRECTORY = routing.pathnames["/annuaire"];

/** The slugs of each locale prefix whose language writes its own (`/ch-fr` → French Swiss). */
const BY_PREFIX: ReadonlyMap<string, LocaleSlugs> = new Map(
	LOCALES.flatMap((locale: Locale) => {
		const market = marketOf(locale);
		const slugs = languageSlugs(market, locale.split("-")[0] ?? locale);
		const isListing = LISTING_SLUG_OF_MARKET[market];
		if (!slugs || !isListing) return [];
		const directory = (typeof DIRECTORY === "string" ? DIRECTORY : DIRECTORY[locale]).slice(1);
		return [[LOCALE_PREFIXES[locale], { slugs, isListing, directory }] as const];
	}),
);

/** True when a locale's language writes slugs of its own (Switzerland's and Belgium's). */
export function hasLocalizedSlugs(locale: Locale): boolean {
	return BY_PREFIX.has(LOCALE_PREFIXES[locale]);
}

type Direction = "localize" | "store";

/**
 * A public path with its listing and place slugs in the other form: `localize` writes stored
 * slugs in the locale's language, `store` reads the language's slugs back to the stored ones.
 * A path that is not a listing (`/{listing}/{place}/{place}`) or a directory hub
 * (`/{directory}/{place}/{place}`) page of such a locale, or a town's frame
 * (`/widget/commune/{place}/{place}`, whose slugs are its hub's), is returned as it is, its query
 * and fragment kept.
 */
function mapSlugs(path: string, direction: Direction): string {
	const cut = path.search(/[?#]/);
	const pathname = cut < 0 ? path : path.slice(0, cut);
	const suffix = cut < 0 ? "" : path.slice(cut);
	const [, prefix = "", ...below] = pathname.split("/");
	const own = BY_PREFIX.get(`/${prefix}`);
	if (!own) return path;
	const { slugs, isListing, directory } = own;
	const frame = below[0] === "widget" && below[1] === "commune";
	const [first, department, place, ...rest] = frame ? [directory, ...below.slice(2)] : below;
	if (!first) return path;

	let listing = first;
	if (first !== directory) {
		const stored = direction === "store" ? (slugs.listing.canonical(first) ?? first) : first;
		if (!isListing(stored)) return path;
		listing = direction === "store" ? stored : slugs.listing.localize(first);
	}
	const segments = frame ? below.slice(0, 2) : [listing];
	if (department !== undefined) {
		const storedDepartment =
			direction === "store" ? (slugs.top.canonical(department) ?? department) : department;
		segments.push(direction === "store" ? storedDepartment : slugs.top.localize(department));
		if (place !== undefined) {
			const local = slugs.local(storedDepartment);
			segments.push(
				!local
					? place
					: direction === "store"
						? (local.canonical(place) ?? place)
						: local.localize(place),
			);
			segments.push(...rest);
		}
	}
	return `/${[prefix, ...segments].join("/")}${suffix}`;
}

/**
 * A public path written in its language's slugs (`/ch-fr/apotheke/geneve` →
 * `/ch-fr/pharmacies/geneve`, `/be/woonzorgcentra/liege` → `/be/woonzorgcentra/luik`); any other
 * path as it is.
 */
export function localizedSlugPath(path: string): string {
	return mapSlugs(path, "localize");
}

/**
 * The path a request with its language's slugs is served at, its stored slugs
 * (`/ch-fr/pharmacies/geneve` → `/ch-fr/apotheke/geneve`); null when it has none to read back.
 */
export function storedSlugPath(pathname: string): string | null {
	const stored = mapSlugs(pathname, "store");
	return stored === pathname ? null : stored;
}

/**
 * Where a path with a stored slug its language writes otherwise moves for good
 * (`/ch-fr/apotheke/geneve` → `/ch-fr/pharmacies/geneve`, `/ch/spital/geneve` →
 * `/ch/spital/genf`, `/be-fr/woonzorgcentra/…` → `/be-fr/maisons-de-repos/…`); null when it is
 * written as it should be (or is not a listing or directory page of such a language).
 */
export function slugMove(pathname: string): string | null {
	const moved = localizedSlugPath(mapSlugs(pathname, "store"));
	return moved === pathname ? null : moved;
}

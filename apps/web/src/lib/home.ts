import type { RegistrySource } from "@apercura/core/country";

/*
 * The rules of the one home every market renders (`app/[locale]/page.tsx`), kept pure so they
 * are unit-tested without a database: which rows the figures print, and how the sources are
 * named.
 */

export type FigureRow = { key: string; label: string; codes: string[] };

/**
 * One figure row per listing, in the order of `codes`: kinds that share a listing share a row
 * (Spain's health centres and local surgeries). `listingOf` maps a profession code to its
 * listing slug, `labelOf` a listing slug to its label.
 */
export function listingRows(
	codes: readonly string[],
	listingOf: (code: string) => string | null,
	labelOf: (slug: string) => string | null,
): FigureRow[] {
	const rows = new Map<string, FigureRow>();
	for (const code of codes) {
		const slug = listingOf(code) ?? code;
		const row = rows.get(slug);
		if (row) row.codes.push(code);
		else rows.set(slug, { key: code, label: labelOf(slug) ?? code, codes: [code] });
	}
	return [...rows.values()];
}

/**
 * Markets whose lists are credited by publisher: the UK's eight lists come from three, Ireland's
 * two HSE layers from one, Slovenia's three from the insurer alone, and Latvia's are better known
 * by who publishes them (the National Health Service, the State Agency of Medicines) than by their
 * datasets' titles, as are Sweden's pharmacies and health centres, from two publishers.
 */
const BY_PUBLISHER: ReadonlySet<string> = new Set(["GB", "CH", "IE", "SI", "LV", "SE"]);

/**
 * The sources a market's figures and specimen credit: the registries that provide its
 * practitioners or facilities, by name, or by publisher where several lists share one (the UK,
 * Switzerland, Ireland, Slovenia). `covered`, when given, keeps only the registries actually imported
 * (Switzerland's cantonal lists): a list that was never imported is not credited.
 */
export function sourceLine(
	country: string,
	registries: readonly Pick<RegistrySource, "id" | "name" | "publisher" | "provides">[],
	covered?: readonly string[] | null,
): string {
	const byPublisher = BY_PUBLISHER.has(country);
	const names = registries
		.filter((registry) => registry.provides.includes("practitioners"))
		.filter((registry) => !covered || covered.includes(registry.id))
		.map((registry) => (byPublisher ? registry.publisher : registry.name));
	return [...new Set(names)].join(byPublisher ? "; " : ", ");
}

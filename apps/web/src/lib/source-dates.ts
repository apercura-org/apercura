import type { RegistrySource } from "@apercura/core/country";

/*
 * How old a market's sources are, where their publishers date them and the date stays behind the
 * imports (`RegistrySource.asOf`: Cyprus's 2024–2025 list of pharmacies and its March 2018 state
 * lists, Ireland's March 2020 HSE layers). An import date alone would make a 2018 list look like
 * this week's: the figures and the data page print these dates beside it.
 */

/** A translator of the `Institutional` namespace (`sourceDates.*`), next-intl's. */
// biome-ignore lint/suspicious/noExplicitAny: next-intl's translators type their keys strictly.
type Translator = (key: any, values?: any) => string;

type Dated = Pick<RegistrySource, "id" | "name" | "provides" | "asOf">;

/** The sources of the pages (`provides` practitioners) that carry a date of their own. */
export function datedSources<T extends Dated>(
	registries: readonly T[],
	covered?: readonly string[] | null,
): (T & { asOf: NonNullable<T["asOf"]> })[] {
	return registries.filter(
		(source): source is T & { asOf: NonNullable<T["asOf"]> } =>
			source.asOf !== undefined &&
			source.provides.includes("practitioners") &&
			(!covered || covered.includes(source.id)),
	);
}

/** An `asOf` date (`2018`, `2018-03`, `2018-03-13`) in the locale's words, at its precision. */
export function asOfDate(value: string, locale: string): string {
	const [year, month, day] = value.split("-");
	const date = new Date(Date.UTC(Number(year), Number(month ?? 1) - 1, Number(day ?? 1), 12));
	const options: Intl.DateTimeFormatOptions = day
		? { dateStyle: "long", timeZone: "UTC" }
		: month
			? { month: "long", year: "numeric", timeZone: "UTC" }
			: { year: "numeric", timeZone: "UTC" };
	return new Intl.DateTimeFormat(locale, options).format(date);
}

/** How old one source is, in words: its edition, or the date of its state. */
export function sourceDateValue(
	t: Translator,
	locale: string,
	asOf: NonNullable<RegistrySource["asOf"]>,
): string {
	return typeof asOf === "string"
		? t("sourceDates.asOf", { date: asOfDate(asOf, locale) })
		: t("sourceDates.edition", { edition: asOf.edition });
}

/**
 * One line for the sources that carry a date ("Κατάλογος Ιδιωτικών Φαρμακείων: έκδοση 2024–2025;
 * …"), sources of the same date named together; null when none does.
 */
export function sourceDatesLine(
	t: Translator,
	locale: string,
	registries: readonly Dated[],
	covered?: readonly string[] | null,
): string | null {
	const byValue = new Map<string, string[]>();
	for (const source of datedSources(registries, covered)) {
		const value = sourceDateValue(t, locale, source.asOf);
		byValue.set(value, [...(byValue.get(value) ?? []), source.name]);
	}
	if (byValue.size === 0) return null;
	const join = new Intl.ListFormat(locale, { style: "long", type: "conjunction" });
	return [...byValue]
		.map(([value, names]) => t("sourceDates.item", { sources: join.format(names), value }))
		.join("; ");
}

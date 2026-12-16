import { SMALL_COUNT } from "@apercura/core/territories";
import { getFormatter, getTranslations } from "next-intl/server";
import { DutyLink } from "~/components/duty/duty-link";
import { CountLinks } from "~/components/listing";
import { TextLink } from "~/components/text-link";
import { marketOf } from "~/i18n/locales";
import { getPathname, type Href } from "~/i18n/navigation";
import type { Locale } from "~/i18n/routing";
import { getTaxonomyLabels } from "~/lib/labels";
import { isDepartmentCity, placeLabel } from "~/lib/places";
import { rhythm, standaloneLink } from "~/lib/rhythm";
import type { KindCount, TerritoryFacts, TerritoryPlace } from "~/server/territories/facts";

/** The kinds shown at once, the most numerous first; the others unfold without a script. */
const KINDS_SHOWN = 12;

/** The commune of a place's directory page; null for a department, and for Paris, which is its own. */
const communeOf = (place: TerritoryPlace, country: string) =>
	place.kind === "department" || isDepartmentCity(country, place.code) ? null : place.slug;

/**
 * What the directory says of the area: who practises there and where, with links to the area's own
 * pages. A territory made of several places has no listing of its own: its kinds are counted, and
 * its places are the links.
 */
export async function TerritoryFactsView({
	locale,
	facts,
}: {
	locale: Locale;
	facts: TerritoryFacts;
}) {
	const t = await getTranslations({ locale, namespace: "Territories.page" });
	const format = await getFormatter({ locale });
	const labels = await getTaxonomyLabels(locale);
	const country = marketOf(locale);
	const [only, another] = facts.places;
	const single = another === undefined ? only : undefined;

	const kinds = (items: readonly KindCount[]) => (
		<dl className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
			{items.map(({ listingSlug, count }) => {
				const label = labels.listing(listingSlug) ?? listingSlug;
				const commune = single ? communeOf(single, country) : null;
				return (
					<div
						key={listingSlug}
						className="flex min-h-11 items-center justify-between gap-3 border-rule-soft border-b text-body text-ink"
					>
						<dt className="min-w-0 break-words">
							{single ? (
								<TextLink
									href={getPathname({
										href: {
											pathname: "/[specialite]/[dept]/[[...rest]]",
											params: {
												specialite: listingSlug,
												dept: single.departmentSlug,
												rest: commune ? [commune] : undefined,
											},
										},
										locale,
									})}
									className={standaloneLink}
								>
									{label}
								</TextLink>
							) : (
								label
							)}
						</dt>
						<dd className="tabular">{format.number(count)}</dd>
					</div>
				);
			})}
		</dl>
	);
	const block = (id: string, title: string, items: readonly KindCount[]) =>
		items.length === 0 ? null : (
			<div className={rhythm.section}>
				<h3 id={id} className="type-subtitle text-ink">
					{title}
				</h3>
				{kinds(items.slice(0, KINDS_SHOWN))}
				{items.length > KINDS_SHOWN ? (
					<details>
						<summary className="min-h-11 cursor-pointer py-2.5 font-semibold text-body text-ink">
							{t("otherKinds", { count: items.length - KINDS_SHOWN })}
						</summary>
						{kinds(items.slice(KINDS_SHOWN))}
					</details>
				) : null}
			</div>
		);

	return (
		<div className={rhythm.blocks}>
			{block("area-practitioners", t("practitioners"), facts.practitioners)}
			{block("area-establishments", t("establishments"), facts.establishments)}
			<p className="max-w-[65ch] text-body text-ink">
				{facts.newPatients === "few"
					? t("fewNewPatients", { limit: SMALL_COUNT })
					: t("newPatients", { count: facts.newPatients })}
			</p>
			{facts.places.length > 0 ? (
				<div className={rhythm.section}>
					<h3 className="type-subtitle text-ink">{t("places")}</h3>
					<CountLinks
						locale={locale}
						items={facts.places.map((place) => {
							const commune = communeOf(place, country);
							const href: Href = commune
								? {
										pathname: "/annuaire/[dept]/[commune]",
										params: { dept: place.departmentSlug, commune },
									}
								: { pathname: "/annuaire/[dept]", params: { dept: place.departmentSlug } };
							return { key: place.id, label: placeLabel(place, country), href, count: place.count };
						})}
					/>
				</div>
			) : null}
			{facts.departments.length > 0 ? (
				<div>
					{facts.departments.map((department) => (
						<DutyLink
							key={department.id}
							locale={locale}
							department={department}
							commune={single && single.kind !== "department" ? single : null}
						/>
					))}
				</div>
			) : null}
		</div>
	);
}

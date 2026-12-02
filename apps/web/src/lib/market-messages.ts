import {
	allAtListingSlugs,
	allBeListingSlugs,
	allChListingSlugs,
	allCyTaxonomySlugs,
	allCzListingSlugs,
	allDeTaxonomySlugs,
	allDkTaxonomySlugs,
	allEeTaxonomySlugs,
	allEsTaxonomySlugs,
	allFiTaxonomySlugs,
	allGbListingSlugs,
	allHrTaxonomySlugs,
	allIeListingSlugs,
	allIsTaxonomySlugs,
	allItListingSlugs,
	allListingSlugs,
	allLtListingSlugs,
	allLvListingSlugs,
	allMtListingSlugs,
	allNlTaxonomySlugs,
	allNoTaxonomySlugs,
	allPlListingSlugs,
	allSeTaxonomySlugs,
	allSiListingSlugs,
	allSkTaxonomySlugs,
} from "@apercura/core/taxonomy";
import type { MarketCountry } from "~/i18n/locales";

type Messages = Record<string, unknown>;

const isObject = (value: unknown): value is Messages =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The listing and profession slugs of each market's taxonomy. */
const MARKET_SLUGS: Readonly<Record<MarketCountry, ReadonlySet<string>>> = {
	FR: allListingSlugs(),
	AT: allAtListingSlugs(),
	GB: allGbListingSlugs(),
	CZ: allCzListingSlugs(),
	// Spain also names its kinds of centre in the singular (`consultorio-local`).
	ES: allEsTaxonomySlugs(),
	IT: allItListingSlugs(),
	// Germany names its kinds of facility in the singular too (`krankenhaus`, `apotheke`).
	DE: allDeTaxonomySlugs(),
	CH: allChListingSlugs(),
	// Estonia names its kinds of provider in the singular (`perearstikeskus`, `apteek`).
	EE: allEeTaxonomySlugs(),
	PL: allPlListingSlugs(), // Norway names its kinds of establishment by keys of their own (`legekontor`, `apoteket`).
	NO: allNoTaxonomySlugs(),
	IE: allIeListingSlugs(),
	// Finland names its kinds of location in the singular (`terveysasema`, `neuvola`).
	FI: allFiTaxonomySlugs(),
	LT: allLtListingSlugs(),
	SI: allSiListingSlugs(),
	// Cyprus names its kinds of facility by keys of their own (`farmakeio`, `nosokomeio`).
	CY: allCyTaxonomySlugs(),
	LV: allLvListingSlugs(),
	// Sweden names its kinds of facility by keys of their own too (`oppenvardsapotek`, `vardcentral`).
	SE: allSeTaxonomySlugs(),
	MT: allMtListingSlugs(),
	// Croatia names its kinds of institution in the singular (`poliklinika`, `laboratorij`).
	HR: allHrTaxonomySlugs(),
	// The Netherlands names its kinds of place by keys of their own (`apotheekvestiging`).
	NL: allNlTaxonomySlugs(),
	BE: allBeListingSlugs(),
	// Denmark names a pharmacy and a branch by keys of their own (`folkeapotek`, `apoteksfilial`).
	DK: allDkTaxonomySlugs(),
	// Slovakia names each kind of facility in the singular (`verejna-lekaren`, `poliklinika`).
	SK: allSkTaxonomySlugs(),
	// Iceland names a pharmacy, a branch and a medical centre by keys of their own (`lyfjabudin`).
	IS: allIsTaxonomySlugs(),
};

/** The `taxonomy` groups keyed by listing or profession slug. */
const SLUG_GROUPS = ["listing", "profession"] as const;

/**
 * The messages a client island of `market` receives, without the labels of the other markets'
 * listings and professions (`taxonomy.listing.*`, `taxonomy.profession.*`): a market's pages only
 * ever name its own, so no market's page weight grows when another one opens. A label no market
 * owns is kept.
 */
export function forMarket(messages: Messages, market: MarketCountry): Messages {
	const taxonomy = messages.taxonomy;
	if (!isObject(taxonomy)) return messages;
	const own = MARKET_SLUGS[market];
	const others = new Set<string>();
	for (const [country, slugs] of Object.entries(MARKET_SLUGS)) {
		if (country === market) continue;
		for (const slug of slugs) if (!own.has(slug)) others.add(slug);
	}
	const pruned: Messages = { ...taxonomy };
	for (const group of SLUG_GROUPS) {
		const labels = taxonomy[group];
		if (!isObject(labels)) continue;
		pruned[group] = Object.fromEntries(
			Object.entries(labels).filter(([slug]) => !others.has(slug)),
		);
	}
	return { ...messages, taxonomy: pruned };
}

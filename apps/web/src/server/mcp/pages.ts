import "server-only";

import { parseEstablishmentSegment, practitionerRoute } from "@apercura/core";
import { getTranslations } from "next-intl/server";
import type { Locale, MarketCountry } from "~/i18n/locales";
import { establishmentIndexable } from "~/lib/establishment-page-facts";
import { sourcesCheckedAt } from "~/lib/legal/checked";
import { identityOf, parsePractitionerKey } from "~/lib/practitioner-key";
import { absoluteUrl } from "~/lib/site-url";
import { type EstablishmentPage, getEstablishment } from "~/server/queries/establishment";
import {
	getMergedPractitionerSlug,
	getPractitionerPage,
	type PractitionerPage,
} from "~/server/queries/practitioner";
import { ToolFailure } from "./result";
import type { PageRef } from "./urls";

/*
 * The pages the tools read, decided as the website decides them: a page the website answers 404
 * for (unknown, removed, suppressed on objection, withheld while a removal request is checked,
 * nothing public to show) is not found here either, and a page it does not index (`noindex`)
 * is not given out either: the server answers what the site's own search and the search
 * engines see, nothing more.
 */

const NOT_FOUND = "No public page of the directory answers this address.";
const NOT_INDEXED =
	"This page is not available through this server. Open it on the website if you have its address.";

/** A practitioner's page by its slug, following a merge once; null where the website says 404. */
async function practitionerPageOf(
	locale: Locale,
	slug: string,
	followMerge = true,
): Promise<PractitionerPage | null> {
	const key = parsePractitionerKey(locale, slug);
	if (!key) return null;
	const page = await getPractitionerPage(identityOf(key));
	if (!page) {
		const merged = followMerge ? await getMergedPractitionerSlug(identityOf(key)) : null;
		return merged ? practitionerPageOf(locale, merged, false) : null;
	}
	const decision = practitionerRoute(slug, {
		slug: page.slug,
		indexable: page.indexable,
		activities: page.payload.activities.map((activity) => ({
			practiceKind: activity.practiceKind,
			hasSite: activity.site !== null,
		})),
	});
	if (decision.kind === "not_found" || page.payload.withheld) return null;
	return page;
}

/** The practitioner's page a tool may read, or a NOT_FOUND / NOT_AVAILABLE failure. */
export async function readablePractitionerPage(ref: PageRef): Promise<PractitionerPage> {
	const page = await practitionerPageOf(ref.locale, ref.slug);
	if (!page) throw new ToolFailure("NOT_FOUND", NOT_FOUND);
	if (!page.indexable) throw new ToolFailure("NOT_AVAILABLE", NOT_INDEXED);
	return page;
}

/** The establishment's page a tool may read (France only), or a failure. */
export async function readableEstablishmentPage(ref: PageRef): Promise<EstablishmentPage> {
	const segment = parseEstablishmentSegment(ref.slug);
	if (!segment) throw new ToolFailure("NOT_FOUND", NOT_FOUND);
	let result = await getEstablishment(ref.slug, segment.finess);
	if (result.kind === "moved") {
		const moved = parseEstablishmentSegment(result.slug);
		result = moved ? await getEstablishment(result.slug, moved.finess) : { kind: "not_found" };
	}
	if (result.kind !== "found") throw new ToolFailure("NOT_FOUND", NOT_FOUND);
	if (!establishmentIndexable(result.page)) throw new ToolFailure("NOT_AVAILABLE", NOT_INDEXED);
	return result.page;
}

/**
 * The credit line of a market's listings and search, as its listing pages print it, the data
 * page that gives every source with its licence, and the day the sources were last read.
 */
export async function marketAttribution(market: MarketCountry, locale: Locale) {
	const t = await getTranslations({ locale, namespace: "Listing" });
	return {
		sources: t("facts.sources"),
		dataPage: absoluteUrl("/donnees", locale),
		sourcesCheckedAt: await sourcesCheckedAt(market),
	};
}

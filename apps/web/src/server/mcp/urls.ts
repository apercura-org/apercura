import { parseEstablishmentSegment } from "@apercura/core";
import { LOCALE_PREFIXES, LOCALES, type Locale, marketOf } from "~/i18n/locales";
import { getPathname } from "~/i18n/navigation";
import { parsePractitionerKey } from "~/lib/practitioner-key";
import { siteOrigin } from "~/lib/site-url";

/*
 * The directory pages the MCP server's `get_page` and `list_appointment_slots` read: a
 * practitioner's (or a facility's) page and a French establishment's, named by their public URL
 * or by their market and slug. Only these two kinds: every other page (a listing, a page of
 * on-duty pharmacies) has its own tool.
 */

export type PageKind = "practitioner" | "establishment";

export type PageRef = {
	kind: PageKind;
	/** The locale of the URL given (`fr`, `fr-en`, `es`…). */
	locale: Locale;
	slug: string;
};

/** The hosts a page URL may name: the public site's, and this deployment's own. */
function allowedHosts(): Set<string> {
	const hosts = new Set(["apercura.org", "www.apercura.org"]);
	try {
		hosts.add(new URL(siteOrigin()).host);
	} catch {
		// siteOrigin() always returns an origin; nothing to add otherwise.
	}
	return hosts;
}

/** The locale whose path prefix starts `path` (the longest: `/fr-en` before `/fr`). */
function localeOfPath(path: string): Locale | null {
	let best: Locale | null = null;
	for (const locale of LOCALES) {
		const prefix = LOCALE_PREFIXES[locale];
		if (path === prefix || path.startsWith(`${prefix}/`)) {
			if (!best || prefix.length > LOCALE_PREFIXES[best].length) best = locale;
		}
	}
	return best;
}

function decoded(value: string): string | null {
	try {
		return decodeURIComponent(value);
	} catch {
		return null;
	}
}

const practitionerPath = (slug: string, locale: Locale) =>
	getPathname({ href: { pathname: "/praticien/[slug]", params: { slug } }, locale });

const establishmentPath = (slug: string, locale: Locale) =>
	getPathname({ href: { pathname: "/etablissement/[slug]", params: { slug } }, locale });

/**
 * The page a public URL names (`https://apercura.org/fr/praticien/{slug}`, with or without a
 * query or a fragment, `?rdv=1` included), or null when it names none: another host, another
 * kind of page, a path that is not one of the two routes.
 */
export function pageRefOfUrl(input: string): PageRef | null {
	let url: URL;
	try {
		url = new URL(input.trim());
	} catch {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return null;
	if (!allowedHosts().has(url.host)) return null;
	const path = decoded(url.pathname.replace(/\/+$/, ""));
	if (!path) return null;
	const locale = localeOfPath(path);
	if (!locale) return null;
	const rest = path.slice(LOCALE_PREFIXES[locale].length).split("/").filter(Boolean);
	if (rest.length !== 2) return null;
	const slug = rest[1] as string;
	if (decoded(practitionerPath(slug, locale)) === path) {
		return { kind: "practitioner", locale, slug };
	}
	if (decoded(establishmentPath(slug, locale)) === path) {
		return { kind: "establishment", locale, slug };
	}
	return null;
}

/**
 * The page a market's slug names in `locale`: a practitioner's or facility's page when the slug
 * reads as one of that market's keys, else a French establishment's; null when it reads as
 * neither.
 */
export function pageRefOfSlug(slug: string, locale: Locale): PageRef | null {
	const clean = slug.trim();
	if (!/^[\p{L}\p{N}-]{1,200}$/u.test(clean)) return null;
	if (parsePractitionerKey(locale, clean)) return { kind: "practitioner", locale, slug: clean };
	if (marketOf(locale) === "FR" && parseEstablishmentSegment(clean)) {
		return { kind: "establishment", locale, slug: clean };
	}
	return null;
}

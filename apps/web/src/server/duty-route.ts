import "server-only";

import { dutyMarketOf, dutyPlaceLevel, hasDutyPlacePages } from "@apercura/core/duty";
import { LOCALE_PREFIXES, marketOf } from "~/i18n/locales";
import { getPathname, type Href } from "~/i18n/navigation";
import { type Locale, routing } from "~/i18n/routing";
import { isDepartmentSlug, isPlaceSlug } from "~/lib/places";
import { getSql } from "./db";
import { lookupPlace } from "./queries/places";

/*
 * The status of a page of on-duty pharmacies, decided in the proxy. The live pages (a place a
 * rota covers) are rendered for each request (who is on duty is the time of the request), and a
 * page rendered at request time has started streaming with a 200 before it reaches its own
 * `notFound()` or redirect (Next.js, "Status codes" with Cache Components): the proxy answers the
 * 404s and the 308s first, from the URL and the places table, as the pages would. It also tells
 * the guide pages (a place no rota covers, a market's hub without a rota) apart: they are cached
 * as the listings are, and get their Cache-Control.
 */

/** Each locale's path of the pages, `/cy/diimerevonta-farmakeia`, `/fr/pharmacie-de-garde`… */
const DUTY_ROOTS: readonly { locale: Locale; root: string }[] = routing.locales
	.map((locale) => {
		const localized = routing.pathnames["/pharmacie-de-garde"];
		const path = typeof localized === "string" ? localized : localized[locale];
		return { locale, root: `${LOCALE_PREFIXES[locale]}${path}` };
	})
	// The longest first: `/ch-fr/…` before `/ch/…` when both could match.
	.sort((a, b) => b.root.length - a.root.length);

/**
 * What the proxy does with a request: a 404, a 308 to the place's current path, or nothing but
 * the guide pages' Cache-Control (`guide`); null for a live page.
 */
export type DutyRouteAnswer =
	| { kind: "not_found"; locale: Locale }
	| { kind: "moved"; path: string }
	| { kind: "guide" };

/**
 * The answer to a page path of the on-duty pharmacies, or null when the path is not one, or a
 * live page answers itself (a market's page with a rota, a place a rota covers). A place of a
 * market without pharmacy pages (Austria's, Poland's…: their hub only), a slug no place bears and
 * a path too deep are 404s; a renamed or merged place moves (308); a market's hub without a rota
 * and a place no rota covers are guide pages (`dutyPlaceLevel`).
 */
export async function dutyRouteAnswer(pathname: string): Promise<DutyRouteAnswer | null> {
	const found = DUTY_ROOTS.find(({ root }) => pathname === root || pathname.startsWith(`${root}/`));
	if (!found) return null;
	const { locale, root } = found;
	const country = marketOf(locale);
	const rest = pathname.slice(root.length).split("/").filter(Boolean);
	if (rest.length === 0) return dutyMarketOf(country) ? null : { kind: "guide" };
	if (!hasDutyPlacePages(country)) return { kind: "not_found", locale };
	const [dept = "", commune = null] = rest;
	if (
		rest.length > 2 ||
		!isDepartmentSlug(dept, country) ||
		(commune !== null && !isPlaceSlug(commune))
	) {
		return { kind: "not_found", locale };
	}
	const resolution = await lookupPlace(getSql(), country, dept, commune);
	if (resolution.kind === "not_found") return { kind: "not_found", locale };
	if (resolution.kind === "moved") {
		const href: Href = resolution.placeSlug
			? {
					pathname: "/pharmacie-de-garde/[dept]/[commune]",
					params: { dept: resolution.departmentSlug, commune: resolution.placeSlug },
				}
			: { pathname: "/pharmacie-de-garde/[dept]", params: { dept: resolution.departmentSlug } };
		return { kind: "moved", path: getPathname({ href, locale }) };
	}
	// The city whose page is its department's has no commune page.
	if (commune !== null && !resolution.place) return { kind: "not_found", locale };
	// A place no rota covers (Spain's rotas are a few cities and provinces): its guide page.
	return dutyPlaceLevel(country, resolution.department.code) === "live" ? null : { kind: "guide" };
}

/**
 * The route a 404 is served from, as the router names it (`/{locale}/pharmacie-de-garde/-`): the
 * department page under a slug no department bears, which the build prerenders as its 404
 * (`generateStaticParams`).
 */
export function dutyNotFoundPath(locale: Locale): string {
	return `/${locale}/pharmacie-de-garde/-`;
}

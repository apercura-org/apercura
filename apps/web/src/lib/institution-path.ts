import { HR_ID_SCHEME, parseHrPractitionerSegment } from "@apercura/core";
import { LOCALE_PREFIXES } from "~/i18n/locales";
import { CROATIAN_SEGMENTS } from "~/i18n/routing";

/*
 * Croatia lists doctors and institutions (#250, #251) through one page route, the practitioner's,
 * but publishes them under two segments: a doctor under `/hr/lijecnik/…` ("doctor"), an
 * institution (a polyclinic, home nursing, a laboratory, a pharmacy, a hospital) under
 * `/hr/ustanova/…` ("institution"), the Croatian form of the establishment route, which Croatia
 * has no other use for. The page's key tells them apart (`hr` and seven digits for a doctor, `hr`
 * and a list's letter for an institution), so the segment is a function of the slug alone:
 * - every link, canonical URL and sitemap entry of an institution is written under
 *   `/hr/ustanova` (`institutionPath`, applied by `~/i18n/navigation` and the sitemaps);
 * - a request under `/hr/ustanova` is served by the practitioner route (`institutionRoute`, read
 *   by the proxy), its sub-pages (`/prijava`, `/uklanjanje`, `/to-sam-ja`) too;
 * - a page under the other segment moves there for good (`croatianPageMove`, 308).
 */

const PREFIX = LOCALE_PREFIXES["hr-HR"];
const DOCTORS = `${PREFIX}/${CROATIAN_SEGMENTS.practitioner}/`;
const INSTITUTIONS = `${PREFIX}/${CROATIAN_SEGMENTS.establishment}/`;

/** True for the slug of a Croatian institution's page (`poliklinika-primjer-hrs555100001`). */
export function isInstitutionSlug(slug: string): boolean {
	const key = parseHrPractitionerSegment(decodeURIComponent(slug));
	return key !== null && key.idScheme !== HR_ID_SCHEME;
}

/** True for the slug of a Croatian doctor's page (`ana-primjer-hr5550001`). */
function isDoctorSlug(slug: string): boolean {
	return parseHrPractitionerSegment(decodeURIComponent(slug))?.idScheme === HR_ID_SCHEME;
}

/** The slug a page path under `base` names (`/hr/lijecnik/{slug}/…`), or null. */
function slugUnder(pathname: string, base: string): string | null {
	if (!pathname.startsWith(base)) return null;
	return pathname.slice(base.length).split("/")[0] || null;
}

/**
 * A public path written where its page belongs: a Croatian institution's page path under
 * `/hr/ustanova` (`/hr/lijecnik/poliklinika-primjer-hrs555100001/prijava` →
 * `/hr/ustanova/poliklinika-primjer-hrs555100001/prijava`); any other path as it is.
 */
export function institutionPath(path: string): string {
	const slug = slugUnder(path, DOCTORS);
	return slug && isInstitutionSlug(slug) ? `${INSTITUTIONS}${path.slice(DOCTORS.length)}` : path;
}

/**
 * The path a request under `/hr/ustanova` is served at: an institution's page by the
 * practitioner route (`/hr/lijecnik/…`, which the proxy hands to the router); null for any other
 * path.
 */
export function institutionRoute(pathname: string): string | null {
	const slug = slugUnder(pathname, INSTITUTIONS);
	return slug && isInstitutionSlug(slug)
		? `${DOCTORS}${pathname.slice(INSTITUTIONS.length)}`
		: null;
}

/**
 * Where a Croatian page path under the wrong segment moves for good: an institution's under
 * `/hr/lijecnik` to `/hr/ustanova`, a doctor's under `/hr/ustanova` to `/hr/lijecnik`; null when
 * it is where it belongs.
 */
export function croatianPageMove(pathname: string): string | null {
	const moved = institutionPath(pathname);
	if (moved !== pathname) return moved;
	const slug = slugUnder(pathname, INSTITUTIONS);
	return slug && isDoctorSlug(slug) ? `${DOCTORS}${pathname.slice(INSTITUTIONS.length)}` : null;
}

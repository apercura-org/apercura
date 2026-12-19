import "server-only";
import type { PracticeSiteTheme } from "@apercura/core/practice-site";
import type { Sql } from "@apercura/db";
import type { ShownAnnouncement } from "../announcements/read";
import { getSql } from "../db";
import { getPractitionerAnnouncements } from "../queries/announcements";
import { getPractitionerPage, type PractitionerPage } from "../queries/practitioner";
import { getPractitionerSchedule } from "../queries/schedule";
import type { PractitionerSchedule } from "../schedule/read";
import { PRACTICE_SITE_COUNTRY } from "./config";
import type { PracticeSiteSettings } from "./view";

/** A site with what its pages are made of, read for this request. */
export interface LoadedPracticeSite {
	settings: PracticeSiteSettings & {
		slug: string;
		theme: PracticeSiteTheme;
		legalConfirmed: boolean;
	};
	page: PractitionerPage;
	schedule: PractitionerSchedule | null;
	/** What the page announces today (FEATURE_ANNOUNCEMENTS). */
	announcements: ShownAnnouncement[];
}

type SiteRow = LoadedPracticeSite["settings"] & {
	country: typeof PRACTICE_SITE_COUNTRY;
	idScheme: string;
	nationalId: string;
	live: boolean;
};

/**
 * One site and whether its page still stands. Never cached: a site goes down with the request
 * that follows its owner's decision, the end of their claim, the withdrawal of their page or the
 * closure of their practice, whatever the caches hold.
 *
 * `live`: the page still belongs to the practice the site was made for, whose owner is still the
 * account that confirmed its legal notice; it is in the directory, neither removed nor withheld
 * while a request about it is checked; and its owner published its content.
 */
async function siteRow(
	sql: Sql,
	key: { slug: string } | { organizationId: string },
): Promise<SiteRow | null> {
	const [row] = await sql<(SiteRow & { published: boolean })[]>`
		SELECT s.slug, s.theme, s.sections, s.welcome, s.legal_name AS "legalName",
			s.legal_address AS "legalAddress", s.legal_siret AS "legalSiret",
			s.legal_confirmed_at IS NOT NULL AS "legalConfirmed",
			p.country, p.id_scheme AS "idScheme", p.national_id AS "nationalId",
			s.published_at IS NOT NULL AS published,
			p.claim_status = 'claimed' AND p.owner_org_id = s.organization_id
				AND p.status = 'active' AND p.withheld_at IS NULL AND p.country = ${PRACTICE_SITE_COUNTRY}
				AND EXISTS (
					SELECT 1 FROM directory.member m
					WHERE m.organization_id = s.organization_id AND m.user_id = s.user_id
						AND 'owner' = ANY (string_to_array(m.role, ','))
				)
				AND EXISTS (
					SELECT 1 FROM directory.practitioner_profiles pr
					WHERE pr.practitioner_id = p.id AND pr.published_at IS NOT NULL
				) AS live
		FROM directory.practice_sites s
		JOIN directory.practitioners p ON p.id = s.practitioner_id
		WHERE ${"slug" in key ? sql`s.slug = ${key.slug}` : sql`s.organization_id = ${key.organizationId} AND p.owner_org_id = s.organization_id`}
		LIMIT 1
	`;
	if (!row || ("slug" in key && !row.published)) return null;
	return row;
}

/** The public site at an address, or null: never made, not published, or taken down. */
export async function publishedPracticeSite(slug: string): Promise<LoadedPracticeSite | null> {
	return load(await siteRow(getSql(), { slug }));
}

/** The site of an organization the caller was checked to own, published or not. */
export async function ownPracticeSite(organizationId: string): Promise<LoadedPracticeSite | null> {
	return load(await siteRow(getSql(), { organizationId }));
}

async function load(row: SiteRow | null): Promise<LoadedPracticeSite | null> {
	if (!row?.live) return null;
	const page = await getPractitionerPage(row);
	if (!page || page.payload.withheld || page.payload.claimStatus !== "claimed") return null;
	const [schedule, announcements] = await Promise.all([
		getPractitionerSchedule(page.payload),
		getPractitionerAnnouncements(page.payload),
	]);
	return { settings: row, page, schedule, announcements };
}

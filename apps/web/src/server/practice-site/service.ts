import "server-only";
import {
	defaultPracticeSiteSections,
	type PracticeSiteSectionKind,
	type PracticeSiteTheme,
	parsePracticeSiteSections,
	practiceSiteSlugFor,
} from "@apercura/core/practice-site";
import type { Database } from "@apercura/db";
import { practiceSites, practitionerProfiles, practitioners } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { PracticeSiteData } from "~/lib/practice-site-schema";
import { isUniqueViolation } from "../booking/errors";
import { getPractitionerPage } from "../queries/practitioner";
import { getPractitionerSchedule } from "../queries/schedule";
import { PRACTICE_SITE_COUNTRY, practiceSiteUrl } from "./config";
import { practiceSiteView } from "./view";

/*
 * The site of a claimed page, edited by its owner (`/pro/site`). The practitioner always comes
 * from the organization the membership middleware checked.
 */

export class PracticeSiteError extends Error {
	constructor(
		readonly code:
			| "NOT_FOUND"
			/** Another site has the address. */
			| "SLUG_TAKEN"
			/** The legal facts are not confirmed: a site cannot be public without them. */
			| "LEGAL_REQUIRED"
			/** The page is not published, or is out of the directory: there is nothing to show. */
			| "PAGE_NOT_PUBLISHED",
	) {
		super(code);
		this.name = "PracticeSiteError";
	}
}

/** The page an organization owns where sites exist, and whether a site of it would answer. */
async function pageOf(db: Pick<Database, "select">, organizationId: string) {
	const [page] = await db
		.select({
			practitionerId: practitioners.id,
			idScheme: practitioners.idScheme,
			nationalId: practitioners.nationalId,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			published: sql<boolean>`${practitioners.status} = 'active' AND ${practitioners.withheldAt} IS NULL
				AND ${practitionerProfiles.publishedAt} IS NOT NULL`,
		})
		.from(practitioners)
		.leftJoin(practitionerProfiles, eq(practitionerProfiles.practitionerId, practitioners.id))
		.where(
			and(
				eq(practitioners.ownerOrgId, organizationId),
				eq(practitioners.claimStatus, "claimed"),
				eq(practitioners.country, PRACTICE_SITE_COUNTRY),
			),
		)
		.limit(1);
	if (!page) throw new PracticeSiteError("NOT_FOUND");
	return { ...page, country: PRACTICE_SITE_COUNTRY };
}

/** Everything `/pro/site` shows, with proposals from the page where nothing was saved yet. */
export async function practiceSiteEditorData(db: Database, organizationId: string) {
	const page = await pageOf(db, organizationId);
	const [site] = await db
		.select()
		.from(practiceSites)
		.where(
			and(
				eq(practiceSites.practitionerId, page.practitionerId),
				eq(practiceSites.organizationId, organizationId),
			),
		);
	// What the page holds today, section by section: an empty one is left out of the site.
	const shown = page.published ? await getPractitionerPage(page) : null;
	const view = shown
		? await practiceSiteView(
				{
					theme: "paper",
					sections: defaultPracticeSiteSections(),
					welcome: null,
					legalName: null,
					legalAddress: null,
					legalSiret: null,
				},
				shown,
				await getPractitionerSchedule(shown.payload),
			)
		: null;
	const name = `${page.firstName} ${page.lastName}`.trim();
	return {
		saved: site !== undefined,
		pagePublished: page.published,
		publishedAt: site?.publishedAt ?? null,
		url: site ? practiceSiteUrl(site.slug) : null,
		/** What precedes and follows the address the owner chooses. */
		address: addressPattern(),
		filled: view?.order ?? ([] as PracticeSiteSectionKind[]),
		values: {
			slug: site?.slug ?? practiceSiteSlugFor(view?.name ?? name),
			theme: (site?.theme ?? "paper") as PracticeSiteTheme,
			sections: site ? parsePracticeSiteSections(site.sections) : defaultPracticeSiteSections(),
			welcome: site?.welcome ?? null,
			legalName: site ? site.legalName : name,
			legalAddress: site
				? site.legalAddress
				: (view?.content.access?.places[0]?.addressLines.join("\n") ?? null),
			legalSiret: site?.legalSiret ?? null,
			legalConfirmed: site?.legalConfirmedAt != null,
		},
	};
}

function addressPattern() {
	const [before = "", after = ""] = practiceSiteUrl("*").split("*");
	return { before, after: after.replace(/\/$/, "") };
}

/**
 * Saves the site. One that is public stays so, and shows the change at once: it can then not lose
 * the confirmation of its legal facts, which publishing asks for.
 */
export async function savePracticeSite(
	db: Database,
	input: { organizationId: string; userId: string; now: Date; site: PracticeSiteData },
) {
	const { organizationId, userId, now, site } = input;
	try {
		return await db.transaction(async (tx) => {
			const { practitionerId } = await pageOf(tx, organizationId);
			// One save of a page's site at a time, the first one included.
			await tx.execute(
				sql`SELECT 1 FROM directory.practitioners WHERE id = ${practitionerId} FOR NO KEY UPDATE`,
			);
			const [stored] = await tx
				.select()
				.from(practiceSites)
				.where(eq(practiceSites.practitionerId, practitionerId));
			const current = stored?.organizationId === organizationId ? stored : null;
			const publishedAt = current?.publishedAt ?? null;
			const { legalConfirmed, ...facts } = site;
			if (publishedAt && !legalConfirmed) throw new PracticeSiteError("LEGAL_REQUIRED");
			const unchanged =
				current?.legalName === facts.legalName &&
				current.legalAddress === facts.legalAddress &&
				current.legalSiret === facts.legalSiret;
			const values = {
				...facts,
				organizationId,
				userId,
				legalConfirmedAt: legalConfirmed
					? ((unchanged ? current?.legalConfirmedAt : null) ?? now)
					: null,
				publishedAt,
				updatedAt: now,
			};
			await tx
				.insert(practiceSites)
				.values({ practitionerId, ...values })
				.onConflictDoUpdate({ target: practiceSites.practitionerId, set: values });
			return { slug: site.slug, url: practiceSiteUrl(site.slug) };
		});
	} catch (error) {
		// Two owners choosing one address at once: the index decides, whoever commits first.
		if (isUniqueViolation(error, "practice_sites_slug_uq")) {
			throw new PracticeSiteError("SLUG_TAKEN");
		}
		throw error;
	}
}

/** Makes the saved site public. */
export async function publishPracticeSite(
	db: Database,
	input: { organizationId: string; now: Date },
) {
	const page = await pageOf(db, input.organizationId);
	if (!page.published) throw new PracticeSiteError("PAGE_NOT_PUBLISHED");
	const mine = eq(practiceSites.organizationId, input.organizationId);
	const [site] = await db
		.update(practiceSites)
		.set({
			publishedAt: sql`coalesce(${practiceSites.publishedAt}, ${input.now.toISOString()}::timestamptz)`,
		})
		.where(and(mine, sql`${practiceSites.legalConfirmedAt} IS NOT NULL`))
		.returning({ slug: practiceSites.slug });
	if (site) return { url: practiceSiteUrl(site.slug) };
	const [draft] = await db.select({ slug: practiceSites.slug }).from(practiceSites).where(mine);
	throw new PracticeSiteError(draft ? "LEGAL_REQUIRED" : "NOT_FOUND");
}

/** Takes the site down. What was entered stays, with the address, for its owner alone. */
export async function unpublishPracticeSite(db: Database, organizationId: string) {
	const [site] = await db
		.update(practiceSites)
		.set({ publishedAt: null })
		.where(eq(practiceSites.organizationId, organizationId))
		.returning({ slug: practiceSites.slug });
	if (!site) throw new PracticeSiteError("NOT_FOUND");
}

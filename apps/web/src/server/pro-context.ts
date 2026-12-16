import "server-only";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import { member, practitioners, user } from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { cache } from "react";
import { ORGANIZATION_ROLES } from "./auth/access";
import { getDb } from "./db";
import { PRACTICE_SITE_COUNTRY } from "./practice-site/config";
import { hostedAgendasOf } from "./structures/agendas/access";
import { structuresEnabled } from "./structures/config";

/**
 * What the signed-in person can reach in the practitioner space: the pages
 * their practices own (with their role), the structures they manage, which are never one of those
 * pages, and whether they administer the platform. Navigation only; every procedure checks again.
 */
export const getProContext = cache(async (userId: string) => {
	const db = getDb();
	const owned = await db
		.select({
			organizationId: member.organizationId,
			role: member.role,
			practitionerId: practitioners.id,
			slug: practitioners.slug,
			country: practitioners.country,
			idScheme: practitioners.idScheme,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			titleCode: practitioners.titleCode,
			professionCode: practitioners.professionCode,
		})
		.from(member)
		.innerJoin(
			practitioners,
			and(
				eq(practitioners.ownerOrgId, member.organizationId),
				eq(practitioners.claimStatus, "claimed"),
			),
		)
		.where(eq(member.userId, userId));
	const pages = owned.filter((page) => page.idScheme !== FR_FINESS_SCHEME);
	const [row] = await db
		.select({ isPlatformAdmin: user.isPlatformAdmin })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	const roles = (role: string) => role.split(",").map((name) => name.trim());
	const editable = pages.filter((page) =>
		roles(page.role).some((role) => ["owner", "practitioner"].includes(role)),
	);
	// Every practice with an agenda the person may run (assistants included).
	const practices = pages
		.filter((page) => roles(page.role).some((role) => ORGANIZATION_ROLES.includes(role as never)))
		.map((page) => ({
			...page,
			isOwner: roles(page.role).includes("owner"),
		}));
	return {
		pages: editable,
		practices,
		/** The page whose web site the person may publish: the one they own, where sites exist. */
		ownPracticeSite:
			practices.find((page) => page.isOwner && page.country === PRACTICE_SITE_COUNTRY) ?? null,
		/**
		 * The structures whose team the person is in; `isOwner` also runs its team, `canEdit` its page.
		 * An assistant, so a secretary, only handles its agendas.
		 */
		structures: structuresEnabled()
			? owned
					.filter((page) => page.idScheme === FR_FINESS_SCHEME)
					.map(({ organizationId, role, slug, lastName }) => ({
						organizationId,
						slug,
						name: lastName,
						isOwner: roles(role).includes("owner"),
						canEdit: roles(role).some((name) => ["owner", "practitioner"].includes(name)),
					}))
			: [],
		/** The agendas structures run for the person: shown with those of their own practice. */
		hostedAgendas: (await hostedAgendasOf(db, { userId, nowMs: Date.now() })).map(
			({ organizationId, structureName, ending }) => ({ organizationId, structureName, ending }),
		),
		/** The practice the agenda pages show (one per person in v1: the first one). */
		practice: practices[0] ?? null,
		isPlatformAdmin: row?.isPlatformAdmin === true,
	};
});

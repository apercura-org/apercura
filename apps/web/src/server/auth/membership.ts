import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import type { Database } from "@apercura/db";
import { member, passkey, user } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { activeAgendaAccess } from "../locum/handover/active-access";
import { hostedAgendasOf } from "../structures/agendas/access";
import { type AgendaScope, TEMPORARY_ROLE } from "./access";

export interface Membership {
	id: string;
	organizationId: string;
	role: string;
	/** The organization is a structure: the owner of an establishment's page. */
	isStructure: boolean;
	/**
	 * Set on a membership that is not the team's: a locum during a replacement, or the practitioner
	 * whose agenda a structure runs. All it may reach.
	 */
	scope: AgendaScope | null;
}

/**
 * The caller's membership in one organization at `nowMs`, read from the database (never from the
 * session): a member of the team, else a locum whose temporary access is open at this instant, else
 * the practitioner whose agenda the structure runs. The window is compared here, on every request,
 * whether or not the job deleted what is over.
 */
export async function findMembership(
	db: Database,
	userId: string,
	organizationId: string,
	nowMs: number,
): Promise<Membership | null> {
	const [row] = await db
		.select({
			id: member.id,
			organizationId: member.organizationId,
			role: member.role,
			isStructure: sql<boolean>`exists (
				select 1 from directory.practitioners p
				where p.owner_org_id = ${member.organizationId} and p.id_scheme = ${FR_FINESS_SCHEME})`,
		})
		.from(member)
		.where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)))
		.limit(1);
	if (row) return { ...row, scope: null };
	const [access] = await activeAgendaAccess(db, { userId, organizationId, nowMs });
	if (access) {
		return {
			id: access.engagementIds[0],
			organizationId,
			role: TEMPORARY_ROLE,
			// Replacements are a practitioner's.
			isStructure: false,
			scope: { practitionerId: access.practitionerId, from: access.from, until: access.until },
		};
	}
	const [hosted] = await hostedAgendasOf(db, { userId, organizationId, nowMs });
	return hosted
		? {
				id: hosted.id,
				organizationId,
				role: TEMPORARY_ROLE,
				isStructure: true,
				scope: hosted.scope,
			}
		: null;
}

/** Platform administrator flag, read from the database on every call. */
export async function isPlatformAdmin(db: Database, userId: string) {
	const [row] = await db
		.select({ isPlatformAdmin: user.isPlatformAdmin })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	return row?.isPlatformAdmin === true;
}

/** Second factors the user has enrolled. */
export async function secondFactors(db: Database, userId: string) {
	const [row] = await db
		.select({ totp: user.twoFactorEnabled })
		.from(user)
		.where(eq(user.id, userId))
		.limit(1);
	const passkeys = await db
		.select({ id: passkey.id })
		.from(passkey)
		.where(eq(passkey.userId, userId));
	return { totp: row?.totp === true, passkeys: passkeys.length };
}

export function hasSecondFactor(factors: { totp: boolean; passkeys: number }) {
	return factors.totp || factors.passkeys > 0;
}

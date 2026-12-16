import type { Database } from "@apercura/db";
import { member, practitioners, structureProfessionals, user } from "@apercura/db/schema";
import { and, count, desc, eq, isNull, or, sql } from "drizzle-orm";
import { parsePractitionerRef } from "~/lib/practitioner-ref";
import { at } from "../booking/sql-time";
import { findPractitionerByRef } from "../claims/service";
import type { Executor } from "../db-executor";
import { notify } from "../notifications/notify";
import { STRUCTURE_LIMITS, STRUCTURE_LINK_DAYS } from "./config";

/*
 * The professionals of a structure: it invites a practitioner whose page is claimed, they accept or
 * decline, and either side ends it whenever they like. The link is a line on two public pages and
 * nothing more: it opens neither the practitioner's page, nor their agenda, nor their figures.
 */

export type StructureErrorCode =
	| "NOT_FOUND"
	/** Nobody claimed the practitioner's page: there is no one to answer. */
	| "NOT_CLAIMED"
	| "ALREADY_INVITED"
	| "ALREADY_LINKED"
	/** They refused or left less than `STRUCTURE_LINK_DAYS` ago. */
	| "DECLINED"
	| "TOO_MANY"
	/** The page cannot go to that person: not a member of the team. */
	| "NO_SUCH_MEMBER"
	/** Neither side's place is in a commune whose time zone is known: no agenda can be there. */
	| "NO_PLACE";

export class StructureError extends Error {
	constructor(readonly code: StructureErrorCode) {
		super(code);
		this.name = "StructureError";
	}
}

const nameOf = (page: { firstName: string; lastName: string }) =>
	`${page.firstName} ${page.lastName}`.trim();

export const OWNERS = { organization: ["update" as const] };

/** The page as the notifications name it, with the organization that owns it, locked or not. */
export async function pageOf(db: Executor, id: number) {
	const [row] = await db
		.select({
			id: practitioners.id,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			ownerOrgId: practitioners.ownerOrgId,
		})
		.from(practitioners)
		.where(eq(practitioners.id, id))
		.limit(1);
	if (!row) throw new StructureError("NOT_FOUND");
	return { ...row, name: nameOf(row) };
}

/** Everyone a structure invited, whatever they answered, for its own team. */
export async function structureProfessionalsOf(db: Executor, structureId: number) {
	return db
		.select({
			id: structureProfessionals.id,
			status: structureProfessionals.status,
			invitedAt: structureProfessionals.invitedAt,
			answeredAt: structureProfessionals.answeredAt,
			slug: practitioners.slug,
			titleCode: practitioners.titleCode,
			civilityCode: practitioners.civilityCode,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			listingSlug: practitioners.listingSlug,
		})
		.from(structureProfessionals)
		.innerJoin(practitioners, eq(practitioners.id, structureProfessionals.practitionerId))
		.where(eq(structureProfessionals.structureId, structureId))
		.orderBy(practitioners.lastName, practitioners.firstName, structureProfessionals.id);
}

/** The structures that invited a practitioner, or show them: never those they declined. */
export async function structuresOfPractitioner(db: Executor, practitionerId: number) {
	return db
		.select({
			id: structureProfessionals.id,
			status: structureProfessionals.status,
			invitedAt: structureProfessionals.invitedAt,
			slug: practitioners.slug,
			name: practitioners.lastName,
			listingSlug: practitioners.listingSlug,
		})
		.from(structureProfessionals)
		.innerJoin(practitioners, eq(practitioners.id, structureProfessionals.structureId))
		.where(
			and(
				eq(structureProfessionals.practitionerId, practitionerId),
				or(
					eq(structureProfessionals.status, "pending"),
					eq(structureProfessionals.status, "accepted"),
				),
			),
		)
		.orderBy(desc(structureProfessionals.invitedAt), structureProfessionals.id);
}

/**
 * Invites the practitioner a reference designates (their RPPS number or the address of their
 * page). Only a claimed page: its owner is the one who answers.
 */
export async function inviteProfessional(
	db: Database,
	input: { structureId: number; ref: string; nowMs: number },
) {
	if (!parsePractitionerRef(input.ref)) throw new StructureError("NOT_FOUND");
	return db.transaction(async (tx) => {
		const practitioner = await findPractitionerByRef(tx, input.ref);
		if (practitioner?.status !== "active" || practitioner.idScheme !== "RPPS") {
			throw new StructureError("NOT_FOUND");
		}
		if (practitioner.claimStatus !== "claimed" || !practitioner.ownerOrgId) {
			throw new StructureError("NOT_CLAIMED");
		}
		const [total] = await tx
			.select({ n: count() })
			.from(structureProfessionals)
			.where(eq(structureProfessionals.structureId, input.structureId));
		if ((total?.n ?? 0) >= STRUCTURE_LIMITS.professionals) throw new StructureError("TOO_MANY");
		const invitedAt = new Date(input.nowMs);
		// One row per pair: two invitations at once make one, and a refusal stands for a while.
		const [row] = await tx
			.insert(structureProfessionals)
			.values({ structureId: input.structureId, practitionerId: practitioner.id, invitedAt })
			.onConflictDoUpdate({
				target: [structureProfessionals.structureId, structureProfessionals.practitionerId],
				set: { status: "pending", invitedAt, answeredAt: null },
				setWhere: sql`${structureProfessionals.status} = 'declined'
					and ${structureProfessionals.answeredAt} <= ${at(input.nowMs)} - make_interval(days => ${STRUCTURE_LINK_DAYS}::integer)`,
			})
			.returning({ id: structureProfessionals.id });
		if (!row) {
			const [existing] = await tx
				.select({ status: structureProfessionals.status })
				.from(structureProfessionals)
				.where(
					and(
						eq(structureProfessionals.structureId, input.structureId),
						eq(structureProfessionals.practitionerId, practitioner.id),
					),
				);
			throw new StructureError(
				existing?.status === "accepted"
					? "ALREADY_LINKED"
					: existing?.status === "declined"
						? "DECLINED"
						: "ALREADY_INVITED",
			);
		}
		const structure = await pageOf(tx, input.structureId);
		await notify(tx, {
			to: { membersWho: OWNERS },
			organizationId: practitioner.ownerOrgId,
			kind: "structure_invitation",
			params: { structure: structure.name },
			path: "/pro/structures",
			dedupeKey: `structure-link:${row.id}:invited:${input.nowMs}`,
		});
		return { id: row.id, practitionerId: practitioner.id, structureName: structure.name };
	});
}

/**
 * The structure withdraws its invitation or stops showing the practitioner. A refusal is not its
 * to erase: it keeps the practitioner from being asked again at once.
 */
export async function removeProfessional(
	db: Database,
	input: { structureId: number; linkId: number },
) {
	return db.transaction(async (tx) => {
		const [row] = await tx
			.delete(structureProfessionals)
			.where(
				and(
					eq(structureProfessionals.id, input.linkId),
					eq(structureProfessionals.structureId, input.structureId),
					sql`${structureProfessionals.status} <> 'declined'`,
				),
			)
			.returning({
				practitionerId: structureProfessionals.practitionerId,
				status: structureProfessionals.status,
			});
		if (!row) throw new StructureError("NOT_FOUND");
		const practitioner = await pageOf(tx, row.practitionerId);
		if (row.status === "accepted" && practitioner.ownerOrgId) {
			const structure = await pageOf(tx, input.structureId);
			await notify(tx, {
				to: { membersWho: OWNERS },
				organizationId: practitioner.ownerOrgId,
				kind: "structure_link_ended",
				params: { name: structure.name },
				path: "/pro/structures",
				dedupeKey: `structure-link:${input.linkId}:removed`,
			});
		}
		return { practitionerId: row.practitionerId };
	});
}

/**
 * The practitioner's answer: yes to an open invitation, or no, at first or later (they leave).
 */
export async function answerStructure(
	db: Database,
	input: { practitionerId: number; linkId: number; accept: boolean; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const [link] = await tx
			.select()
			.from(structureProfessionals)
			.where(
				and(
					eq(structureProfessionals.id, input.linkId),
					eq(structureProfessionals.practitionerId, input.practitionerId),
				),
			)
			.for("update");
		const answerable = input.accept
			? link?.status === "pending"
			: link && link.status !== "declined";
		if (!link || !answerable) throw new StructureError("NOT_FOUND");
		await tx
			.update(structureProfessionals)
			.set({
				status: input.accept ? "accepted" : "declined",
				answeredAt: new Date(input.nowMs),
			})
			.where(eq(structureProfessionals.id, link.id));
		const structure = await pageOf(tx, link.structureId);
		const practitioner = await pageOf(tx, link.practitionerId);
		if (structure.ownerOrgId) {
			await notify(tx, {
				to: { membersWho: OWNERS },
				organizationId: structure.ownerOrgId,
				kind: input.accept ? "structure_link_accepted" : "structure_link_ended",
				params: { name: practitioner.name },
				path: `/pro/structures/${structure.ownerOrgId}/professionnels`,
				dedupeKey: `structure-link:${link.id}:answered:${input.nowMs}`,
			});
		}
		return { structureId: link.structureId };
	});
}

/** The owners of a page's organization, to write to them. */
export async function ownersOfPage(db: Database, pageId: number) {
	return db
		.select({ email: user.email, name: user.name, locale: user.locale })
		.from(practitioners)
		.innerJoin(
			member,
			and(eq(member.organizationId, practitioners.ownerOrgId), eq(member.role, "owner")),
		)
		.innerJoin(user, and(eq(user.id, member.userId), isNull(user.frozenAt)))
		.where(eq(practitioners.id, pageId));
}

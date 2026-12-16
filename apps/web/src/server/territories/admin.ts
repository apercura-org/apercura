import "server-only";
import { randomUUID } from "node:crypto";
import {
	parseTerritoryCodes,
	TERRITORY_LIMITS,
	type TerritoryDraftStatus,
	type TerritoryStatus,
} from "@apercura/core/territories";
import type { Database } from "@apercura/db";
import {
	member,
	organization,
	territories,
	territoryDrafts,
	territoryPlaces,
	user,
} from "@apercura/db/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import type { TerritorySetup } from "~/lib/territory-schema";
import { type AuditAction, recordAudit } from "~/server/audit";
import type { Transaction } from "~/server/db-executor";
import { photoUrl } from "~/server/storage";
import { TERRITORY_COUNTRY, TERRITORY_ROLE } from "./config";
import { contentOf } from "./content";
import { TerritoryError } from "./errors";
import { dropLogo, lockDraft } from "./service";

/*
 * What an administrator of the platform does with the territories: their name, address and places,
 * who writes their page, what goes online and what is taken down. Every change is in the audit log,
 * in its transaction, as counts and ids.
 */

/** The administrator who acts, for the audit log. */
export interface TerritoryAdmin {
	userId: string;
	headers: Headers;
}

const audit = (
	tx: Transaction,
	admin: TerritoryAdmin,
	action: AuditAction & `territory.${string}`,
	territoryId: string,
	details?: Record<string, number>,
) =>
	recordAudit(tx, {
		actor: admin.userId,
		action,
		subjectType: "territory",
		subjectId: territoryId,
		headers: admin.headers,
		details,
	});

/** Every territory, those whose text waits for an answer first, the oldest before. */
export async function listTerritories(db: Database) {
	const rows = await db.execute<{
		id: string;
		name: string;
		status: TerritoryStatus;
		draft: TerritoryDraftStatus;
		places: number;
		editors: number;
	}>(sql`
		select t.id, t.name, t.status, d.status as draft,
			(select count(*) from directory.territory_places p where p.territory_id = t.id)::integer
				as places,
			(select count(*) from directory.member m
				where m.organization_id = t.organization_id and m.role = ${TERRITORY_ROLE})::integer
				as editors
		from directory.territories t join directory.territory_drafts d on d.territory_id = t.id
		order by d.status = 'submitted' desc, d.submitted_at, t.name, t.id
	`);
	return [...rows];
}

/** One territory as an administrator sets it up: what waits for an answer, where and by whom. */
export async function territoryForAdmin(db: Database, territoryId: string) {
	const [row] = await db
		.select({ territory: territories, draft: territoryDrafts })
		.from(territories)
		.innerJoin(territoryDrafts, eq(territoryDrafts.territoryId, territories.id))
		.where(eq(territories.id, territoryId));
	if (!row) throw new TerritoryError("NOT_FOUND");
	const { territory, draft } = row;
	const { logoKey, ...texts } = contentOf(draft);
	const places = await db.execute<{ code: string; name: string }>(sql`
		select p.code, p.name from directory.territory_places t
		join directory.places p on p.id = t.place_id
		where t.territory_id = ${territoryId}::uuid
		order by p.kind = 'department' desc, p.code
	`);
	const editors =
		territory.organizationId === null
			? []
			: await db
					.select({ userId: user.id, name: user.name, email: user.email })
					.from(member)
					.innerJoin(user, eq(user.id, member.userId))
					.where(
						and(
							eq(member.organizationId, territory.organizationId),
							eq(member.role, TERRITORY_ROLE),
						),
					)
					.orderBy(asc(user.email));
	return {
		id: territory.id,
		name: territory.name,
		slug: territory.slug,
		status: territory.status as TerritoryStatus,
		/** The address can no longer change. */
		slugLocked: territory.publishedAt !== null,
		/** The page online has a presentation. */
		presented: territory.introduction !== null,
		draft: {
			...texts,
			logoUrl: logoKey === null ? null : photoUrl(logoKey),
			revision: draft.revision,
			status: draft.status as TerritoryDraftStatus,
			reason: draft.reason,
		},
		places: [...places].map(({ code, name }) => ({ code, name })),
		editors,
	};
}

/**
 * The places of official codes, each one looked up in France's: a commune that merged is the one it
 * merged into, and a code no place bears is named in the refusal, for the administrator to correct.
 */
async function placesOf(tx: Transaction, text: string): Promise<number[]> {
	const { codes, invalid } = parseTerritoryCodes(text);
	if (invalid.length > 0) throw new TerritoryError("UNKNOWN_PLACES", invalid);
	if (codes.length > TERRITORY_LIMITS.places) throw new TerritoryError("TOO_MANY_PLACES");
	if (codes.length === 0) return [];
	const list = (kind: "department" | "town") =>
		`{${codes
			.filter((code) => code.kind === kind)
			.map(({ code }) => code)
			.join(",")}}`;
	const rows = await tx.execute<{ id: number; code: string }>(sql`
		select coalesce(p.successor_id, p.id) as id, p.code from directory.places p
		where p.country = ${TERRITORY_COUNTRY}
			and (p.removed_at is null or p.successor_id is not null)
			and ((p.kind = 'department' and p.code = any (${list("department")}::text[]))
				or (p.kind in ('commune', 'arrondissement') and p.code = any (${list("town")}::text[])))
	`);
	const found = new Set([...rows].map((row) => row.code));
	const unknown = codes.map(({ code }) => code).filter((code) => !found.has(code));
	if (unknown.length > 0) throw new TerritoryError("UNKNOWN_PLACES", unknown);
	return [...new Set([...rows].map((row) => row.id))];
}

async function writePlaces(tx: Transaction, territoryId: string, placeIds: readonly number[]) {
	await tx.delete(territoryPlaces).where(eq(territoryPlaces.territoryId, territoryId));
	if (placeIds.length > 0) {
		await tx.insert(territoryPlaces).values(placeIds.map((placeId) => ({ territoryId, placeId })));
	}
}

async function refuseTakenSlug(tx: Transaction, slug: string, territoryId: string | null) {
	const [taken] = await tx
		.select({ id: territories.id })
		.from(territories)
		.where(eq(territories.slug, slug));
	if (taken && taken.id !== territoryId) throw new TerritoryError("SLUG_TAKEN");
}

/** The organization the editors are members of. It owns no page and no calendar. */
async function createOrganization(tx: Transaction, name: string): Promise<string> {
	const id = randomUUID();
	await tx.insert(organization).values({ id, name, slug: `territory-${id}` });
	return id;
}

export async function createTerritory(db: Database, setup: TerritorySetup, admin: TerritoryAdmin) {
	return db.transaction(async (tx) => {
		await refuseTakenSlug(tx, setup.slug, null);
		const placeIds = await placesOf(tx, setup.places);
		const [created] = await tx
			.insert(territories)
			.values({
				name: setup.name,
				slug: setup.slug,
				organizationId: await createOrganization(tx, setup.name),
			})
			// Two administrators at once: the second one is told, not answered an error.
			.onConflictDoNothing()
			.returning({ id: territories.id });
		if (!created) throw new TerritoryError("SLUG_TAKEN");
		await tx.insert(territoryDrafts).values({ territoryId: created.id });
		await writePlaces(tx, created.id, placeIds);
		await audit(tx, admin, "territory.create", created.id, { places: placeIds.length });
		return created;
	});
}

async function lockTerritory(tx: Transaction, territoryId: string) {
	const [territory] = await tx
		.select()
		.from(territories)
		.where(eq(territories.id, territoryId))
		.for("update");
	if (!territory) throw new TerritoryError("NOT_FOUND");
	return territory;
}

export async function updateTerritory(
	db: Database,
	territoryId: string,
	setup: TerritorySetup,
	admin: TerritoryAdmin,
) {
	await db.transaction(async (tx) => {
		const territory = await lockTerritory(tx, territoryId);
		if (setup.slug !== territory.slug) {
			if (territory.publishedAt !== null) throw new TerritoryError("SLUG_LOCKED");
			await refuseTakenSlug(tx, setup.slug, territoryId);
		}
		const placeIds = await placesOf(tx, setup.places);
		if (placeIds.length === 0 && territory.status === "published") {
			throw new TerritoryError("NO_PLACES");
		}
		await tx
			.update(territories)
			.set({ name: setup.name, slug: setup.slug, updatedAt: new Date() })
			.where(eq(territories.id, territoryId));
		if (territory.organizationId !== null) {
			await tx
				.update(organization)
				.set({ name: setup.name })
				.where(eq(organization.id, territory.organizationId));
		}
		await writePlaces(tx, territoryId, placeIds);
		await audit(tx, admin, "territory.update", territoryId, { places: placeIds.length });
	});
}

/** Puts the page online, or takes it down: its address then answers 404, like its frame. */
export async function setTerritoryOnline(
	db: Database,
	territoryId: string,
	online: boolean,
	nowMs: number,
	admin: TerritoryAdmin,
) {
	await db.transaction(async (tx) => {
		const territory = await lockTerritory(tx, territoryId);
		if (
			online === (territory.status === "published") ||
			(!online && territory.status === "draft")
		) {
			throw new TerritoryError("TRANSITION_REFUSED");
		}
		if (online) {
			const [place] = await tx
				.select({ placeId: territoryPlaces.placeId })
				.from(territoryPlaces)
				.where(eq(territoryPlaces.territoryId, territoryId))
				.limit(1);
			if (!place) throw new TerritoryError("NO_PLACES");
		}
		const now = new Date(nowMs);
		await tx
			.update(territories)
			.set({
				status: online ? "published" : "suspended",
				publishedAt: territory.publishedAt ?? now,
				updatedAt: now,
			})
			.where(eq(territories.id, territoryId));
		await audit(tx, admin, online ? "territory.publish" : "territory.suspend", territoryId);
	});
}

/**
 * Lets an existing account write the page. The address is one its owner verified: an account
 * anybody could open under a public body's address has no right on its page.
 */
export async function addTerritoryEditor(
	db: Database,
	territoryId: string,
	email: string,
	admin: TerritoryAdmin,
) {
	await db.transaction(async (tx) => {
		const territory = await lockTerritory(tx, territoryId);
		const [account] = await tx
			.select({ id: user.id })
			.from(user)
			.where(
				and(
					eq(sql`lower(${user.email})`, email.trim().toLowerCase()),
					eq(user.emailVerified, true),
				),
			);
		if (!account) throw new TerritoryError("UNKNOWN_ACCOUNT");
		let { organizationId } = territory;
		if (organizationId === null) {
			organizationId = await createOrganization(tx, territory.name);
			await tx.update(territories).set({ organizationId }).where(eq(territories.id, territoryId));
		}
		const added = await tx
			.insert(member)
			.values({ id: randomUUID(), organizationId, userId: account.id, role: TERRITORY_ROLE })
			.onConflictDoNothing()
			.returning({ id: member.id });
		if (added.length > 0) await audit(tx, admin, "territory.editor_add", territoryId);
	});
}

export async function removeTerritoryEditor(
	db: Database,
	territoryId: string,
	userId: string,
	admin: TerritoryAdmin,
) {
	await db.transaction(async (tx) => {
		const { organizationId } = await lockTerritory(tx, territoryId);
		if (organizationId === null) return;
		const removed = await tx
			.delete(member)
			.where(
				and(
					eq(member.organizationId, organizationId),
					eq(member.userId, userId),
					eq(member.role, TERRITORY_ROLE),
				),
			)
			.returning({ id: member.id });
		if (removed.length > 0) await audit(tx, admin, "territory.editor_remove", territoryId);
	});
}

/**
 * Answers a text that waits, at the revision the administrator read. Approved, it replaces the one
 * on the page; refused, it goes back with the reason and the page keeps what it had.
 */
export async function reviewDraft(
	db: Database,
	input: {
		territoryId: string;
		revision: number;
		/** Null: approved. */
		refusal: string | null;
		admin: TerritoryAdmin;
	},
) {
	const { territoryId, refusal, admin } = input;
	await db.transaction(async (tx) => {
		const territory = await lockTerritory(tx, territoryId);
		const draft = await lockDraft(tx, territoryId, input.revision);
		if (draft.status !== "submitted") throw new TerritoryError("NOTHING_TO_REVIEW");
		const now = new Date();
		await tx
			.update(territoryDrafts)
			.set({ status: refusal === null ? "approved" : "refused", reason: refusal, updatedAt: now })
			.where(eq(territoryDrafts.territoryId, territoryId));
		if (refusal === null) {
			await tx
				.update(territories)
				.set({ ...contentOf(draft), updatedAt: now })
				.where(eq(territories.id, territoryId));
			await dropLogo(tx, territory.logoKey);
		}
		await audit(
			tx,
			admin,
			refusal === null ? "territory.approve" : "territory.refuse",
			territoryId,
			{ revision: draft.revision },
		);
	});
}

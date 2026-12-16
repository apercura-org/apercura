import "server-only";
import type { TerritoryDraftStatus, TerritoryStatus } from "@apercura/core/territories";
import type { Database } from "@apercura/db";
import { territories, territoryDrafts } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import type { TerritoryContent } from "~/lib/territory-schema";
import type { Executor, Transaction } from "~/server/db-executor";
import { photoUrl } from "~/server/storage";
import { TERRITORY_ROLE } from "./config";
import { contentOf, type TerritoryDraftRow, type TerritoryTexts } from "./content";
import { TerritoryError } from "./errors";

/*
 * What the members of a territory do: write its page, and send it to an administrator. Nothing
 * they write is online before that (./admin.ts), and nothing here chooses the places, the address
 * or the publication.
 */

/** Condition on alias `t` (territories): this person is one of its editors. */
const editedBy = (userId: string) => sql`exists (
	select 1 from directory.member m
	where m.organization_id = t.organization_id and m.user_id = ${userId}
		and m.role = ${TERRITORY_ROLE}
)`;

/** The territories a person writes the page of, by name. */
export async function territoriesOf(db: Executor, userId: string) {
	const rows = await db.execute<{ id: string; name: string }>(sql`
		select t.id, t.name from directory.territories t where ${editedBy(userId)} order by t.name, t.id
	`);
	return [...rows].map(({ id, name }) => ({ id, name }));
}

/** Read from the database at each request: an editor who was removed has no access any more. */
export async function editsTerritory(
	db: Executor,
	territoryId: string,
	userId: string,
): Promise<boolean> {
	const rows = await db.execute(sql`
		select 1 from directory.territories t where t.id = ${territoryId}::uuid and ${editedBy(userId)}
	`);
	return rows.length > 0;
}

/** A territory with what its members wrote last, for its editors and for an administrator. */
export async function territoryWithDraft(db: Executor, territoryId: string) {
	const [row] = await db
		.select({ territory: territories, draft: territoryDrafts })
		.from(territories)
		.innerJoin(territoryDrafts, eq(territoryDrafts.territoryId, territories.id))
		.where(eq(territories.id, territoryId));
	if (!row) throw new TerritoryError("NOT_FOUND");
	const { territory, draft } = row;
	const { logoKey, ...content } = contentOf(draft);
	return {
		id: territory.id,
		name: territory.name,
		slug: territory.slug,
		status: territory.status as TerritoryStatus,
		draft: {
			...content,
			logoUrl: logoKey === null ? null : photoUrl(logoKey),
			revision: draft.revision,
			status: draft.status as TerritoryDraftStatus,
			reason: draft.reason,
		},
	};
}

/** The draft under its row lock, at the revision the caller had on screen. */
export async function lockDraft(
	tx: Transaction,
	territoryId: string,
	revision: number | null,
): Promise<TerritoryDraftRow> {
	const [draft] = await tx
		.select()
		.from(territoryDrafts)
		.where(eq(territoryDrafts.territoryId, territoryId))
		.for("update");
	if (!draft) throw new TerritoryError("NOT_FOUND");
	if (revision !== null && draft.revision !== revision) {
		throw new TerritoryError("STALE_REVISION");
	}
	return draft;
}

/** A change makes the text a draft again: what an administrator reads is what was sent. */
export async function changeDraft(
	tx: Transaction,
	draft: TerritoryDraftRow,
	content: Partial<TerritoryTexts>,
) {
	const revision = draft.revision + 1;
	await tx
		.update(territoryDrafts)
		.set({
			...content,
			revision,
			status: "draft",
			reason: null,
			submittedAt: null,
			updatedAt: new Date(),
		})
		.where(eq(territoryDrafts.territoryId, draft.territoryId));
	return { revision };
}

/**
 * Queues a logo nobody prints any more: `jobs:tick` deletes it, so that a transaction that fails
 * never leaves a page without its picture.
 */
export async function dropLogo(tx: Transaction, key: string | null) {
	if (key === null) return;
	await tx.execute(sql`
		insert into directory.storage_deletions (key)
		select ${key}::text where not exists (
			select 1 from directory.territories where logo_key = ${key}
			union all
			select 1 from directory.territory_drafts where logo_key = ${key}
		)
		on conflict (key) do nothing
	`);
}

export async function saveDraft(
	db: Database,
	input: { territoryId: string; revision: number; content: TerritoryContent },
) {
	return db.transaction(async (tx) => {
		const draft = await lockDraft(tx, input.territoryId, input.revision);
		return changeDraft(tx, draft, input.content);
	});
}

/** Sends the text to the administrators. Nothing is sent twice, nor a page with nothing on it. */
export async function submitDraft(
	db: Database,
	input: { territoryId: string; revision: number; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const draft = await lockDraft(tx, input.territoryId, input.revision);
		if (draft.status === "submitted" || draft.status === "approved") {
			throw new TerritoryError("TRANSITION_REFUSED");
		}
		if (Object.values(contentOf(draft)).every((value) => value === null)) {
			throw new TerritoryError("NOTHING_TO_REVIEW");
		}
		await tx
			.update(territoryDrafts)
			.set({
				status: "submitted",
				reason: null,
				submittedAt: new Date(input.nowMs),
				updatedAt: new Date(input.nowMs),
			})
			.where(eq(territoryDrafts.territoryId, input.territoryId));
	});
}

export async function removeDraftLogo(
	db: Database,
	input: { territoryId: string; revision: number },
) {
	return db.transaction(async (tx) => {
		const draft = await lockDraft(tx, input.territoryId, input.revision);
		const changed = await changeDraft(tx, draft, { logoKey: null });
		await dropLogo(tx, draft.logoKey);
		return changed;
	});
}

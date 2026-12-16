import type { Database } from "@apercura/db";
import { structureProfessionals } from "@apercura/db/schema";
import { eq, or, sql } from "drizzle-orm";
import { at } from "../booking/sql-time";
import type { Transaction } from "../db-executor";
import { endAgendasOfPractitioner } from "./agendas/lifecycle";
import { STRUCTURE_LINK_DAYS } from "./config";

/*
 * What becomes of the links between structures and practitioners when one side goes. Never asks
 * whether the feature is on: it works with FEATURE_STRUCTURES off.
 */

/**
 * Every link of a page, whichever side it is on, and the agendas a structure runs for it: its
 * owner is gone, or it goes back to what the register says. The pages at the other end expire with
 * this one's cache tag.
 */
export async function deleteStructureLinks(tx: Transaction, pageId: number, nowMs = Date.now()) {
	await endAgendasOfPractitioner(tx, pageId, nowMs);
	await tx
		.delete(structureProfessionals)
		.where(
			or(
				eq(structureProfessionals.structureId, pageId),
				eq(structureProfessionals.practitionerId, pageId),
			),
		);
}

/** Invitations left without an answer, and refusals old enough to be asked again. */
export async function purgeStructureLinks(db: Pick<Database, "execute">, nowMs: number) {
	const deleted = await db.execute(sql`
		delete from directory.structure_professionals
		where status <> 'accepted'
			and coalesce(answered_at, invited_at) <= ${at(nowMs)} - make_interval(days => ${STRUCTURE_LINK_DAYS}::integer)
	`);
	return deleted.count ?? 0;
}

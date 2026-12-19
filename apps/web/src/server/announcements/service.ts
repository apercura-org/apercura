import "server-only";
import {
	ANNOUNCEMENT_LIMITS,
	type AnnouncementKind,
	announcementLatestEnd,
	announcementPhase,
	isActiveAnnouncement,
	orderAnnouncements,
} from "@apercura/core/announcements";
import type { Database } from "@apercura/db";
import { practitionerAnnouncements } from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import type { AnnouncementData } from "~/lib/announcement-schema";
import { recordAudit } from "../audit";
import { practitionerTransaction } from "../booking/locks";
import { cacheTags } from "../cache-tags";
import { expireTag, type Revalidate } from "../refresh";
import { announcementToday, regionColumn } from "./read";

/*
 * The announcements of a claimed page, entered by its owner or their team at `/pro/horaires`. The
 * practitioner always comes from the organization the membership middleware checked. Every change
 * is in the platform audit log (who, which page, never the text), for the reports about a notice.
 */

export class AnnouncementError extends Error {
	constructor(readonly code: "NOT_FOUND" | "PAST" | "TOO_MANY") {
		super(code);
		this.name = "AnnouncementError";
	}
}

/** Today for a practitioner, and whether their page is published. */
async function pageOf(db: Pick<Database, "$client">, practitionerId: number, nowMs: number) {
	const [row] = await db.$client<
		{ country: string; regionCode: string | null; published: boolean }[]
	>`
		SELECT p.country, ${regionColumn(db.$client)} AS "regionCode",
			EXISTS (
				SELECT 1 FROM directory.practitioner_profiles pr
				WHERE pr.practitioner_id = p.id AND pr.published_at IS NOT NULL
			) AS published
		FROM directory.practitioners p WHERE p.id = ${practitionerId}
	`;
	if (!row) throw new AnnouncementError("NOT_FOUND");
	return {
		today: announcementToday(row.country, row.regionCode, nowMs),
		published: row.published,
	};
}

const columns = {
	id: practitionerAnnouncements.id,
	kind: practitionerAnnouncements.kind,
	title: practitionerAnnouncements.title,
	body: practitionerAnnouncements.body,
	startsOn: practitionerAnnouncements.startsOn,
	endsOn: practitionerAnnouncements.endsOn,
	pinned: practitionerAnnouncements.pinned,
};

/** What the editor shows: the announcements shown or to come, in the order the page prints them. */
export async function announcementsEditorData(
	db: Database,
	input: { practitionerId: number; nowMs: number },
) {
	const { practitionerId, nowMs } = input;
	const [{ today, published }, rows] = await Promise.all([
		pageOf(db, practitionerId, nowMs),
		db
			.select(columns)
			.from(practitionerAnnouncements)
			.where(eq(practitionerAnnouncements.practitionerId, practitionerId)),
	]);
	const announcements = orderAnnouncements(
		rows
			.map((row) => ({
				...row,
				kind: row.kind as AnnouncementKind,
				phase: announcementPhase(row, today),
			}))
			.filter((row) => row.phase !== "ended"),
	);
	return {
		published,
		/** The earliest first and last day of a new announcement. */
		today,
		/** The latest last day of an announcement starting today. */
		latestEnd: announcementLatestEnd(today),
		limit: ANNOUNCEMENT_LIMITS.active,
		announcements,
	};
}

export type AnnouncementsEditorData = Awaited<ReturnType<typeof announcementsEditorData>>;

/**
 * Adds or changes an announcement. Under the practitioner's lock, so two requests at once cannot
 * both find room for a fifth.
 */
export async function saveAnnouncement(
	db: Database,
	input: {
		practitionerId: number;
		userId: string;
		nowMs: number;
		announcement: AnnouncementData;
		headers?: Headers;
	},
): Promise<{ id: number }> {
	const { practitionerId, userId, nowMs, headers } = input;
	const { id, ...announcement } = input.announcement;
	const { today } = await pageOf(db, practitionerId, nowMs);
	const phase = announcementPhase(announcement, today);
	if (phase === "ended") throw new AnnouncementError("PAST");
	return practitionerTransaction(db, practitionerId, async (tx) => {
		const existing = await tx
			.select({
				id: practitionerAnnouncements.id,
				startsOn: practitionerAnnouncements.startsOn,
				endsOn: practitionerAnnouncements.endsOn,
			})
			.from(practitionerAnnouncements)
			.where(eq(practitionerAnnouncements.practitionerId, practitionerId));
		if (id !== null && !existing.some((row) => row.id === id)) {
			throw new AnnouncementError("NOT_FOUND");
		}
		const active = existing.filter((row) => row.id !== id && isActiveAnnouncement(row, today));
		if (active.length >= ANNOUNCEMENT_LIMITS.active) throw new AnnouncementError("TOO_MANY");
		// The caller expires the pages at once: they show this phase from now on.
		const values = {
			...announcement,
			displayedPhase: phase,
			updatedBy: userId,
			updatedAt: new Date(nowMs),
		};
		let saved: { id: number };
		if (id !== null) {
			await tx
				.update(practitionerAnnouncements)
				.set(values)
				.where(eq(practitionerAnnouncements.id, id));
			saved = { id };
		} else {
			const [row] = await tx
				.insert(practitionerAnnouncements)
				.values({ ...values, practitionerId, createdBy: userId })
				.returning({ id: practitionerAnnouncements.id });
			if (!row) throw new AnnouncementError("NOT_FOUND");
			saved = row;
		}
		await recordAudit(tx, {
			actor: userId,
			action: id === null ? "announcement.create" : "announcement.update",
			subjectType: "practitioner_announcement",
			subjectId: String(saved.id),
			details: { practitionerId },
			...(headers ? { headers } : {}),
		});
		return saved;
	});
}

export async function deleteAnnouncement(
	db: Database,
	input: { practitionerId: number; userId: string; id: number; headers?: Headers },
) {
	const { practitionerId, userId, id, headers } = input;
	await db.transaction(async (tx) => {
		const deleted = await tx
			.delete(practitionerAnnouncements)
			.where(
				and(
					eq(practitionerAnnouncements.id, id),
					eq(practitionerAnnouncements.practitionerId, practitionerId),
				),
			)
			.returning({ id: practitionerAnnouncements.id });
		if (deleted.length === 0) throw new AnnouncementError("NOT_FOUND");
		await recordAudit(tx, {
			actor: userId,
			action: "announcement.delete",
			subjectType: "practitioner_announcement",
			subjectId: String(id),
			details: { practitionerId },
			...(headers ? { headers } : {}),
		});
	});
}

/**
 * The pages that print a practitioner's announcements: their own and its practice site, which read
 * them through the same cached query. The page's read model is not rebuilt: none of this is in it.
 */
export function expireAnnouncementPages(
	practitionerId: number,
	revalidate: Revalidate = expireTag,
) {
	revalidate(cacheTags.practitioner(practitionerId));
	revalidate(cacheTags.announcements(practitionerId));
}

import "server-only";
import { randomUUID } from "node:crypto";
import { addDays } from "@apercura/core/locum";
import type { LocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { locumProfiles, locumStudentLicences, user } from "@apercura/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { studentListings } from "~/lib/locum-labels";
import {
	type CouncilChannel,
	LICENCE_FIELDS,
	type LicenceApproval,
	type LicenceRequest,
} from "~/lib/locum-licence-schema";
import { recordAudit } from "~/server/audit";
import { isUniqueViolation } from "~/server/booking/errors";
import { platformKeyConfigured } from "~/server/crypto/platform";
import type { Executor, Transaction } from "~/server/db-executor";
import { notify } from "~/server/notifications/notify";
import {
	documentPurgeDate,
	documentType,
	openDocument,
	storeDocument,
} from "~/server/sealed-documents";
import { type StorageDriver, storageConfigured } from "~/server/storage";
import { matchAgain } from "./applications";
import { todayInParis } from "./clock";
import { departmentName, locumStanding } from "./eligibility";
import { LocumError } from "./errors";
import { LICENCE_PATH, tellLicenceEnded } from "./licence-notices";

/*
 * A student's licence de remplacement: they send it, an administrator checks it with the council
 * that issued it, and it lets them replace until its last day (`locumStanding`). A renewal is a
 * new request: the licence it renews goes on until the new one is approved.
 *
 * Locks: the person's profile, then the licence. An acceptance holds the profile, so a licence is
 * never revoked in the middle of one.
 */

type LicenceRow = typeof locumStudentLicences.$inferSelect;

type LicenceStatus =
	| "pending"
	| "approved"
	| "refused"
	| "withdrawn"
	| "revoked"
	| "replaced"
	| "expired";

/** A month before the last day, the person is told once: the council needs time too. */
export const LICENCE_REMINDER_DAYS = 30;

/** Whether this instance can keep a licence: without a storage and a key, nobody can send one. */
export function licenceDocumentsEnabled(): boolean {
	return storageConfigured() && platformKeyConfigured();
}

/** An approved licence past its last day is expired, whether or not the job has written it yet. */
function statusOn(row: Pick<LicenceRow, "status" | "expiresOn">, today: LocalDate): LicenceStatus {
	const status = row.status as LicenceStatus;
	return status === "approved" && row.expiresOn < today ? "expired" : status;
}

/** French departments, where the councils are: what the form offers and the server accepts. */
export async function councils(db: Executor): Promise<{ code: string; name: string }[]> {
	const rows = await db.execute<{ code: string; name: string }>(sql`
		select code, name from directory.places
		where country = 'FR' and kind = 'department' and removed_at is null
		order by code
	`);
	return [...rows];
}

/**
 * Sends a licence for review. The document is sealed and stored first: when the row cannot be
 * written (someone sent another at the same moment), the object is deleted again.
 */
export async function requestLicence(
	db: Database,
	storage: StorageDriver,
	input: { userId: string; data: LicenceRequest; bytes: Uint8Array; nowMs: number },
): Promise<{ id: string }> {
	const { userId, data, nowMs } = input;
	const contentType = documentType(input.bytes);
	if (!contentType) throw new LocumError("BAD_DOCUMENT");
	const today = todayInParis(nowMs);
	if (data.expiresOn < today) throw new LocumError("LICENCE_OVER");
	if (
		data.expiresOn > addDays(today, LICENCE_FIELDS.yearsAhead * 366) ||
		!studentListings()[data.professionCode].includes(data.listingSlug) ||
		!(await councils(db)).some((council) => council.code === data.councilCode)
	) {
		throw new LocumError("LICENCE_INVALID");
	}
	if ((await locumStanding(db, userId, today))?.via === "claimed_page") {
		throw new LocumError("PAGE_HELD");
	}
	if (await pendingLicence(db, userId)) throw new LocumError("LICENCE_PENDING");
	const id = randomUUID();
	const storageKey = await storeDocument(storage, "student_licences", id, input.bytes);
	try {
		await db.insert(locumStudentLicences).values({
			id,
			userId,
			...data,
			storageKey,
			contentType,
			byteSize: input.bytes.byteLength,
			createdAt: new Date(nowMs),
		});
	} catch (error) {
		await storage.delete(storageKey);
		if (isUniqueViolation(error, "student_licences_one_pending_uq")) {
			throw new LocumError("LICENCE_PENDING");
		}
		throw error;
	}
	return { id };
}

async function pendingLicence(db: Executor, userId: string): Promise<{ id: string } | null> {
	const [row] = await db
		.select({ id: locumStudentLicences.id })
		.from(locumStudentLicences)
		.where(
			and(eq(locumStudentLicences.userId, userId), eq(locumStudentLicences.status, "pending")),
		);
	return row ?? null;
}

/** Takes back a request nobody has decided on. Its document goes with the next run of the job. */
export async function withdrawLicence(db: Database, userId: string, nowMs: number) {
	const withdrawn = await db
		.update(locumStudentLicences)
		.set({ status: "withdrawn", purgeAfter: new Date(nowMs) })
		.where(and(eq(locumStudentLicences.userId, userId), eq(locumStudentLicences.status, "pending")))
		.returning({ id: locumStudentLicences.id });
	if (withdrawn.length === 0) throw new LocumError("TRANSITION_REFUSED");
}

/** A licence as its holder and an administrator read it: never its storage key. */
function licenceFacts(row: LicenceRow, council: string, today: LocalDate) {
	return {
		id: row.id,
		status: statusOn(row, today),
		firstName: row.firstName,
		lastName: row.lastName,
		professionCode: row.professionCode,
		listingSlug: row.listingSlug,
		councilCode: row.councilCode,
		council,
		expiresOn: row.expiresOn,
		rpps: row.rpps,
		reason: row.reason,
		createdAt: row.createdAt,
		decidedAt: row.decidedAt,
	};
}
export type LicenceFacts = ReturnType<typeof licenceFacts>;

/**
 * The caller's licences: the approved one, the request that waits, and what became of the latest
 * other one when it says more (a refusal and its reason, a licence that ended).
 */
export async function myLicences(db: Database, userId: string, nowMs: number) {
	const today = todayInParis(nowMs);
	const rows = await db
		.select({
			licence: locumStudentLicences,
			council: sql<string>`${departmentName(sql`${locumStudentLicences.councilCode}`)}`,
		})
		.from(locumStudentLicences)
		.where(eq(locumStudentLicences.userId, userId))
		.orderBy(sql`${locumStudentLicences.createdAt} desc`);
	const licences = rows.map((row) => licenceFacts(row.licence, row.council, today));
	const latest = licences.find(({ status }) => status !== "withdrawn" && status !== "replaced");
	return {
		/** False: this instance cannot receive a document. */
		enabled: licenceDocumentsEnabled(),
		approved: licences.find(({ status }) => status === "approved") ?? null,
		pending: licences.find(({ status }) => status === "pending") ?? null,
		ended: latest && ["refused", "revoked", "expired"].includes(latest.status) ? latest : null,
	};
}
export type MyLicences = Awaited<ReturnType<typeof myLicences>>;

/** Whether the person has ever sent a licence that is still on record: what the menu follows. */
export async function hasLicence(db: Executor, userId: string): Promise<boolean> {
	const [row] = await db
		.select({ id: locumStudentLicences.id })
		.from(locumStudentLicences)
		.where(eq(locumStudentLicences.userId, userId))
		.limit(1);
	return row !== undefined;
}

// ---------------------------------------------------------------------------
// Review, by an administrator of the platform
// ---------------------------------------------------------------------------

/** Licences waiting for an answer, oldest first, then the approved ones, the first to end first. */
export async function licenceQueue(db: Database, nowMs: number) {
	const today = todayInParis(nowMs);
	const list = (status: "pending" | "approved") =>
		db
			.select({
				licence: locumStudentLicences,
				council: sql<string>`${departmentName(sql`${locumStudentLicences.councilCode}`)}`,
				email: user.email,
			})
			.from(locumStudentLicences)
			.innerJoin(user, eq(user.id, locumStudentLicences.userId))
			.where(
				and(
					eq(locumStudentLicences.status, status),
					status === "approved" ? sql`${locumStudentLicences.expiresOn} >= ${today}` : undefined,
				),
			)
			.orderBy(
				status === "pending" ? locumStudentLicences.createdAt : locumStudentLicences.expiresOn,
				locumStudentLicences.id,
			)
			.limit(200);
	const facts = (rows: Awaited<ReturnType<typeof list>>) =>
		rows.map((row) => ({ ...licenceFacts(row.licence, row.council, today), email: row.email }));
	return { pending: facts(await list("pending")), approved: facts(await list("approved")) };
}

/** Everything an administrator decides on: what was typed, the account, the licence it renews. */
export async function licenceForReview(
	db: Database,
	input: { id: string; adminId: string; nowMs: number },
) {
	const today = todayInParis(input.nowMs);
	const [row] = await db
		.select({
			licence: locumStudentLicences,
			council: sql<string>`${departmentName(sql`${locumStudentLicences.councilCode}`)}`,
			email: user.email,
			accountCreatedAt: user.createdAt,
			frozenAt: user.frozenAt,
		})
		.from(locumStudentLicences)
		.innerJoin(user, eq(user.id, locumStudentLicences.userId))
		.where(eq(locumStudentLicences.id, input.id));
	if (!row) throw new LocumError("NOT_FOUND");
	const { licence } = row;
	const [renewed] =
		licence.status === "pending"
			? await db
					.select({ expiresOn: locumStudentLicences.expiresOn })
					.from(locumStudentLicences)
					.where(
						and(
							eq(locumStudentLicences.userId, licence.userId),
							eq(locumStudentLicences.status, "approved"),
						),
					)
			: [];
	return {
		...licenceFacts(licence, row.council, today),
		account: { email: row.email, createdAt: row.accountCreatedAt, frozen: row.frozenAt !== null },
		document: {
			contentType: licence.contentType,
			byteSize: licence.byteSize,
			purged: licence.purgedAt !== null,
		},
		check:
			licence.councilChannel && licence.councilConfirmedOn
				? {
						channel: licence.councilChannel as CouncilChannel,
						confirmedOn: licence.councilConfirmedOn,
					}
				: null,
		/** Last day of the licence this request renews, which goes on until the decision. */
		renews: renewed?.expiresOn ?? null,
		own: licence.userId === input.adminId,
		today,
	};
}

/** Decrypts the document for an administrator, after writing the audit entry. */
export async function readLicenceDocument(
	db: Database,
	storage: StorageDriver,
	input: { id: string; adminId: string; headers?: Headers },
) {
	const [licence] = await db
		.select()
		.from(locumStudentLicences)
		.where(eq(locumStudentLicences.id, input.id));
	if (!licence || licence.purgedAt) throw new LocumError("NOT_FOUND");
	await recordAudit(db, {
		actor: input.adminId,
		action: "student_licence.decrypt",
		subjectType: "student_licence",
		subjectId: licence.id,
		headers: input.headers,
	});
	const document = await openDocument(storage, "student_licences", licence);
	if (!document) throw new LocumError("NOT_FOUND");
	return document;
}

interface Decision {
	id: string;
	adminId: string;
	nowMs: number;
	headers?: Headers;
}

/** Whom to write to once a decision is committed. */
interface DecidedLicence {
	userId: string;
	expiresOn: LocalDate;
}

/**
 * Takes the locks a decision needs and checks that it is still to be taken: of two administrators
 * at once, the second reads that it is done.
 */
async function lockLicence(tx: Transaction, input: Decision, from: "pending" | "approved") {
	const [found] = await tx
		.select({ userId: locumStudentLicences.userId })
		.from(locumStudentLicences)
		.where(eq(locumStudentLicences.id, input.id));
	if (!found) throw new LocumError("NOT_FOUND");
	const [profile] = await tx
		.select()
		.from(locumProfiles)
		.where(eq(locumProfiles.userId, found.userId))
		.for("no key update");
	const [licence] = await tx
		.select()
		.from(locumStudentLicences)
		.where(eq(locumStudentLicences.id, input.id))
		.for("update");
	if (!licence) throw new LocumError("NOT_FOUND");
	if (licence.userId === input.adminId) throw new LocumError("OWN_LICENCE");
	if (licence.status !== from) throw new LocumError("TRANSITION_REFUSED");
	return { licence, profile: profile ?? null };
}

async function audit(
	tx: Transaction,
	input: Decision,
	action: "student_licence.approve" | "student_licence.refuse" | "student_licence.revoke",
) {
	await recordAudit(tx, {
		actor: input.adminId,
		action,
		subjectType: "student_licence",
		subjectId: input.id,
		headers: input.headers,
	});
}

/**
 * Approves a licence, once the administrator has compared it with the document and the council
 * has confirmed it. The licence it renews ends at that moment.
 */
export async function approveLicence(
	db: Database,
	input: Decision & { approval: LicenceApproval },
): Promise<DecidedLicence> {
	const { approval, nowMs } = input;
	const today = todayInParis(nowMs);
	if (approval.confirmedOn > today) throw new LocumError("LICENCE_INVALID");
	return db.transaction(async (tx) => {
		const { licence, profile } = await lockLicence(tx, input, "pending");
		if (licence.expiresOn < today) throw new LocumError("LICENCE_OVER");
		const [holder] = await tx
			.select({ frozenAt: user.frozenAt })
			.from(user)
			.where(eq(user.id, licence.userId));
		if (!holder || holder.frozenAt) throw new LocumError("LOCUM_NOT_ELIGIBLE");
		const now = new Date(nowMs);
		await tx
			.update(locumStudentLicences)
			.set({ status: "replaced", endedAt: now })
			.where(
				and(
					eq(locumStudentLicences.userId, licence.userId),
					eq(locumStudentLicences.status, "approved"),
				),
			);
		await tx
			.update(locumStudentLicences)
			.set({
				status: "approved",
				approvedAt: now,
				decidedAt: now,
				decidedBy: input.adminId,
				councilChannel: approval.channel,
				councilConfirmedOn: approval.confirmedOn,
				purgeAfter: documentPurgeDate(nowMs),
				// This very answer names the last day: no second message when it is that near.
				remindedAt: licence.expiresOn <= addDays(today, LICENCE_REMINDER_DAYS) ? now : null,
			})
			.where(eq(locumStudentLicences.id, licence.id));
		if (profile) await matchAgain(tx, profile.id);
		await audit(tx, input, "student_licence.approve");
		await notify(tx, {
			to: [licence.userId],
			kind: "licence_approved",
			params: {},
			path: LICENCE_PATH,
			dedupeKey: `licence:${licence.id}:approved`,
		});
		return { userId: licence.userId, expiresOn: licence.expiresOn };
	});
}

/** Refuses a request; the person reads the reason. A licence approved before goes on. */
export async function refuseLicence(
	db: Database,
	input: Decision & { reason: string },
): Promise<DecidedLicence> {
	return db.transaction(async (tx) => {
		const { licence } = await lockLicence(tx, input, "pending");
		await tx
			.update(locumStudentLicences)
			.set({
				status: "refused",
				reason: input.reason,
				decidedAt: new Date(input.nowMs),
				decidedBy: input.adminId,
				purgeAfter: documentPurgeDate(input.nowMs),
			})
			.where(eq(locumStudentLicences.id, licence.id));
		await audit(tx, input, "student_licence.refuse");
		await notify(tx, {
			to: [licence.userId],
			kind: "licence_refused",
			params: {},
			path: LICENCE_PATH,
			dedupeKey: `licence:${licence.id}:refused`,
		});
		return { userId: licence.userId, expiresOn: licence.expiresOn };
	});
}

/**
 * Ends an approved licence before its last day. The person takes no new replacement; those already
 * confirmed stay, and both sides of each are told: ending one is theirs to decide.
 */
export async function revokeLicence(
	db: Database,
	input: Decision & { reason: string },
): Promise<DecidedLicence> {
	return db.transaction(async (tx) => {
		const { licence, profile } = await lockLicence(tx, input, "approved");
		const now = new Date(input.nowMs);
		await tx
			.update(locumStudentLicences)
			.set({
				status: "revoked",
				reason: input.reason,
				decidedAt: now,
				decidedBy: input.adminId,
				endedAt: now,
			})
			.where(eq(locumStudentLicences.id, licence.id));
		if (profile) {
			await matchAgain(tx, profile.id);
			await tellLicenceEnded(
				tx,
				{ profile, licence: { id: licence.id, coversUntil: null } },
				input.nowMs,
			);
		}
		await audit(tx, input, "student_licence.revoke");
		await notify(tx, {
			to: [licence.userId],
			kind: "licence_revoked",
			params: {},
			path: LICENCE_PATH,
			dedupeKey: `licence:${licence.id}:revoked`,
		});
		return { userId: licence.userId, expiresOn: licence.expiresOn };
	});
}

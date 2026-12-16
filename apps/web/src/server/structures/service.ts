import "server-only";
import { registryPhones } from "@apercura/core";
import {
	FR_FINESS_SCHEME,
	FR_STRUCTURE_PROFESSIONS,
	isFrStructureProfession,
} from "@apercura/core/taxonomy";
import type { Database } from "@apercura/db";
import { claimDocuments, claims, member, practitioners } from "@apercura/db/schema";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Accessibility } from "~/lib/owner-content";
import type { StructureData } from "~/lib/structure-schema";
import { recordAudit } from "../audit";
import { closeOrganization, finalizeClosures } from "../booking/closure";
import { claimLettersEnabled } from "../claims/letters/config";
import { ClaimError, claimSubject, openClaim } from "../claims/service";
import type { Transaction } from "../db-executor";
import { notify } from "../notifications/notify";
import { releasePage } from "../profile/release";
import { saveProfile } from "../profile/service";
import { STRUCTURE_COUNTRY } from "./config";
import { StructureError } from "./links";

/*
 * A structure (FEATURE_STRUCTURES): a health centre or a maison de santé whose establishment page
 * is claimed. Its page is a row of `directory.practitioners` like any other (scheme `FR-FINESS`),
 * owned by an organization, so its claim, profile, opening hours, closures and team are those of
 * a practitioner's page. What is here is what differs.
 */

// ---------------------------------------------------------------------------
// Claim
// ---------------------------------------------------------------------------

/** The structure of a FINESS number, as its claim reads it, or null when it cannot be claimed. */
async function findStructure(db: Database | Transaction, finess: string) {
	const [row] = await db
		.select()
		.from(practitioners)
		.where(
			and(
				eq(practitioners.country, STRUCTURE_COUNTRY),
				eq(practitioners.idScheme, FR_FINESS_SCHEME),
				eq(practitioners.nationalId, finess),
				eq(practitioners.status, "active"),
				isNull(practitioners.withheldAt),
				inArray(practitioners.professionCode, [...FR_STRUCTURE_PROFESSIONS]),
			),
		)
		.limit(1);
	return row ?? null;
}

/**
 * What the register gives to prove a claim with: a number an administrator calls, an address a code
 * can be posted to (FEATURE_CLAIM_BY_POST). Its policy needs one of them, besides the document.
 */
async function registryContacts(
	db: Database | Transaction,
	page: NonNullable<Awaited<ReturnType<typeof findStructure>>>,
) {
	const { subject } = await claimSubject(db, page);
	const post = claimLettersEnabled() && subject.hasPostalAddress === true;
	return { post, reachable: post || registryPhones(subject).length > 0 };
}

/** What the claim's first page says about a structure. */
export async function structurePreview(db: Database, finess: string) {
	const page = await findStructure(db, finess);
	if (!page) throw new ClaimError("NOT_FOUND");
	const contacts = await registryContacts(db, page);
	return {
		id: page.id,
		slug: page.slug,
		name: page.lastName,
		finess: page.nationalId,
		listingSlug: page.listingSlug,
		claimStatus: page.claimStatus,
		claimable: contacts.reachable,
		/** A code can be posted to it, in place of the call. */
		byPost: contacts.post,
	};
}

/**
 * Opens (or returns) the caller's claim on a structure. Refused at once when the register has
 * neither a phone to call nor an address to write to: the claim could never be approved.
 */
export async function startStructureClaim(db: Database, userId: string, finess: string) {
	return openClaim(db, userId, async (tx) => {
		const page = await findStructure(tx, finess);
		if (page && !(await registryContacts(tx, page)).reachable) {
			throw new ClaimError("METHOD_UNAVAILABLE");
		}
		return page;
	});
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** The page a structure owns. The middleware checked the membership, and that it is a structure. */
export async function structureOfOrganization(db: Database, organizationId: string) {
	const [row] = await db
		.select({ id: practitioners.id, professionCode: practitioners.professionCode })
		.from(practitioners)
		.where(
			and(
				eq(practitioners.ownerOrgId, organizationId),
				eq(practitioners.claimStatus, "claimed"),
				eq(practitioners.idScheme, FR_FINESS_SCHEME),
			),
		)
		.limit(1);
	// Its register may file it under another kind since the claim: the page keeps its facts only.
	if (!row || !isFrStructureProfession(row.professionCode)) throw new StructureError("NOT_FOUND");
	return row;
}

/** What the structure's page editor shows. */
export async function structureEditorData(db: Database, structureId: number) {
	const [row] = await db.$client<
		{
			slug: string;
			name: string;
			finess: string;
			listingSlug: string;
			status: string;
			registerPhone: string | null;
			bio: string | null;
			languages: string[] | null;
			accessibility: Accessibility | null;
			website: string | null;
			phone: string | null;
			showPhone: boolean | null;
			updatedAt: Date | null;
		}[]
	>`
		SELECT p.slug, p.last_name AS name, p.national_id AS finess, p.listing_slug AS "listingSlug",
			p.status,
			(SELECT coalesce(s.phone, a.ameli_phone) FROM directory.activities a
				JOIN directory.sites s ON s.id = a.site_id AND s.removed_at IS NULL
				WHERE a.practitioner_id = p.id AND a.removed_at IS NULL
				ORDER BY a.is_primary DESC, a.id LIMIT 1) AS "registerPhone",
			pr.bio, pr.languages, pr.accessibility, pr.website, pr.phone,
			pr.show_phone AS "showPhone", pr.updated_at AS "updatedAt"
		FROM directory.practitioners p
		LEFT JOIN directory.practitioner_profiles pr ON pr.practitioner_id = p.id
		WHERE p.id = ${structureId}
	`;
	if (!row) throw new StructureError("NOT_FOUND");
	const { bio, languages, accessibility, website, phone, showPhone, ...page } = row;
	return {
		...page,
		content: {
			bio,
			languages: languages ?? [],
			accessibility: accessibility ?? { stepFree: null, lift: null, parking: null, notes: null },
			website,
			phone,
			showPhone: showPhone ?? true,
		},
	};
}

/** Saves what a structure states: the facts of a practitioner's page that are not a person's. */
export async function saveStructure(db: Database, structureId: number, data: StructureData) {
	await saveProfile(db, structureId, {
		...data,
		headline: null,
		billingSector: null,
		optam: null,
		carteVitale: null,
		fees: { items: [], note: null },
		paymentMethods: [],
		hiddenFields: [],
	});
}

// ---------------------------------------------------------------------------
// Handing over, closing
// ---------------------------------------------------------------------------

/**
 * Makes a member the owner of a structure, whose page keeps everything it states: the verified
 * claim follows them, without the documents of the person who leaves (deleted by the next run of
 * the claim-document purge). Null when they are not of the team, or when the person handing it over
 * no longer owns it (two hand-overs at once make one owner).
 */
export async function handOverStructure(
	tx: Transaction,
	input: { structureId: number; organizationId: string; fromUserId: string; toUserId: string },
) {
	const [owner] = await tx
		.select({ id: member.id })
		.from(member)
		.where(
			and(
				eq(member.organizationId, input.organizationId),
				eq(member.userId, input.fromUserId),
				eq(member.role, "owner"),
			),
		)
		.for("update");
	if (!owner) return null;
	const [promoted] = await tx
		.update(member)
		.set({ role: "owner" })
		.where(
			and(
				eq(member.organizationId, input.organizationId),
				eq(member.userId, input.toUserId),
				ne(member.userId, input.fromUserId),
			),
		)
		.returning({ id: member.id });
	if (!promoted) return null;
	const [claim] = await tx
		.update(claims)
		.set({ userId: input.toUserId })
		.where(and(eq(claims.practitionerId, input.structureId), eq(claims.status, "verified")))
		.returning({ id: claims.id });
	if (claim) {
		await tx
			.update(claimDocuments)
			.set({ purgeAfter: new Date() })
			.where(and(eq(claimDocuments.claimId, claim.id), isNull(claimDocuments.purgedAt)));
	}
	const [page] = await tx
		.select({ name: practitioners.lastName })
		.from(practitioners)
		.where(eq(practitioners.id, input.structureId));
	await notify(tx, {
		to: [input.toUserId],
		organizationId: input.organizationId,
		kind: "structure_handed_over",
		params: { structure: page?.name ?? "" },
		path: `/pro/structures/${input.organizationId}`,
		dedupeKey: `structure:${input.structureId}:owner:${promoted.id}:${Date.now()}`,
	});
	return promoted;
}

/** The owner hands the structure over to a member and stays in its team, without the owner's rights. */
export async function transferStructure(
	db: Database,
	input: {
		structureId: number;
		organizationId: string;
		userId: string;
		toUserId: string;
		headers?: Headers;
	},
) {
	await db.transaction(async (tx) => {
		const promoted = await handOverStructure(tx, { ...input, fromUserId: input.userId });
		if (!promoted) throw new StructureError("NO_SUCH_MEMBER");
		await tx
			.update(member)
			.set({ role: "practitioner" })
			.where(and(eq(member.organizationId, input.organizationId), eq(member.userId, input.userId)));
		await recordAudit(tx, {
			actor: input.userId,
			action: "structure.transfer",
			subjectType: "organization",
			subjectId: input.organizationId,
			headers: input.headers,
		});
	});
}

/**
 * Closes a structure: its team loses access at once, and its page goes back to the register's
 * facts. The owner's account stays. The agendas it ran go back to the practitioners' practices
 * (`returned`), with the appointments still to come.
 */
export async function closeStructure(
	db: Database,
	input: {
		structureId: number;
		organizationId: string;
		userId: string;
		nowMs: number;
		headers?: Headers;
	},
) {
	const returned = await db.transaction(async (tx) => {
		const closed = await closeOrganization(tx, {
			organizationId: input.organizationId,
			actor: `user:${input.userId}`,
			nowMs: input.nowMs,
		});
		await releasePage(tx, input.structureId);
		await tx
			.update(claims)
			.set({ status: "withdrawn", decidedAt: new Date(input.nowMs) })
			.where(and(eq(claims.practitionerId, input.structureId), eq(claims.status, "verified")));
		await recordAudit(tx, {
			actor: input.userId,
			action: "organization.close",
			subjectType: "organization",
			subjectId: input.organizationId,
			headers: input.headers,
		});
		return closed.returned;
	});
	await finalizeClosures(db, input.nowMs, [input.organizationId]).catch((error: unknown) => {
		console.error("Structure closure left to the scheduled jobs:", error);
	});
	return { returned };
}

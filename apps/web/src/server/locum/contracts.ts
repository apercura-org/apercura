import "server-only";
import { type LocumDay, otherParty } from "@apercura/core/locum";
import {
	type ContractContent,
	type ContractEvent,
	type ContractPerson,
	type ContractSide,
	type ContractStatus,
	contractAfter,
	hasContract,
	isSameName,
	isStudent,
} from "@apercura/core/locum/contract";
import type { LocalDate } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import {
	locumContractEvents,
	locumContracts,
	locumEngagementDays,
	locumEngagements,
	locumMissions,
	locumProfiles,
	locumStudentLicences,
	practitioners,
} from "@apercura/db/schema";
import { and, asc, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { type ContractDetails, type ContractDraft, termsFor } from "~/lib/locum-contract-schema";
import type { Executor, Transaction } from "~/server/db-executor";
import { markPathRead } from "~/server/notifications/inbox";
import { todayIn } from "./clock";
import { LOCUM_LIMITS } from "./config";
import { contractPdf, sha256 } from "./contract-pdf";
import { readDocument, storing } from "./contract-store";
import {
	departmentName,
	locumStanding,
	missionSites,
	requireReplacedPractitioner,
} from "./eligibility";
import { type EngagementParty, partyCondition } from "./engagements";
import { LocumError } from "./errors";
import { contractPath, contractReference, tellOfContract } from "./notices";

/*
 * Contracts of a replacement, from the draft to both signatures (docs/locum.md). Every change
 * locks the engagement, then the contract, so two people never act on the same state at once; a
 * signature names the hash of the document it was read in, every other change the version.
 */

/** The side the procedure established, and the person acting for it. */
export type ContractParty = EngagementParty & { userId: string };

type EngagementRow = typeof locumEngagements.$inferSelect;
export type ContractRow = typeof locumContracts.$inferSelect;
export type ContractEventRow = typeof locumContractEvents.$inferSelect;

export const contentOf = (row: ContractRow) => row.content as ContractContent;
export const statusOf = (row: ContractRow) => row.status as ContractStatus;

const OPEN: ContractStatus[] = ["draft", "proposed", "partly_signed"];
const CONCLUDED: ContractStatus[] = ["signed", "signed_on_paper"];

/** The party's engagement, under its lock unless it only reads. */
export async function engagementOf(
	db: Executor,
	party: ContractParty,
	engagementId: string,
	lock = false,
): Promise<EngagementRow> {
	const query = db
		.select()
		.from(locumEngagements)
		.where(and(eq(locumEngagements.id, engagementId), await partyCondition(db, party)));
	const [row] = await (lock ? query.for("update") : query);
	if (!row) throw new LocumError("NOT_FOUND");
	return row;
}

/** The contract and its engagement, both locked, as this party may see them. */
async function lockContract(tx: Transaction, party: ContractParty, contractId: string) {
	const [found] = await tx
		.select({ engagementId: locumContracts.engagementId })
		.from(locumContracts)
		.where(eq(locumContracts.id, contractId));
	if (!found) throw new LocumError("NOT_FOUND");
	const engagement = await engagementOf(tx, party, found.engagementId, true);
	const [contract] = await tx
		.select()
		.from(locumContracts)
		.where(eq(locumContracts.id, contractId))
		.for("update");
	// A draft the locum was never shown does not exist for them.
	if (!contract || (party.side === "locum" && contract.version === 0)) {
		throw new LocumError("NOT_FOUND");
	}
	return { engagement, contract };
}

/** The status the event leads to; nothing new is agreed on a cancelled replacement. */
function next(engagement: EngagementRow, contract: ContractRow, event: ContractEvent) {
	if (engagement.status === "cancelled" && event !== "void") {
		throw new LocumError("ENGAGEMENT_CANCELLED");
	}
	const status = contractAfter(statusOf(contract), event);
	if (!status) throw new LocumError("TRANSITION_REFUSED");
	return status;
}

async function record(
	tx: Transaction,
	contract: ContractRow,
	party: ContractParty,
	nowMs: number,
	event: Pick<typeof locumContractEvents.$inferInsert, "kind"> &
		Partial<typeof locumContractEvents.$inferInsert>,
) {
	await tx.insert(locumContractEvents).values({
		contractId: contract.id,
		version: contract.version,
		side: party.side,
		userId: party.userId,
		at: new Date(nowMs),
		...event,
	});
}

/** What a page prints of a person: their number, and their first place as an address. */
async function person(
	db: Executor,
	name: string,
	practitionerId: number | null | undefined,
): Promise<ContractPerson> {
	if (!practitionerId) return { name, rpps: "", address: "", council: "" };
	const [row] = await db
		.select({ rpps: practitioners.nationalId })
		.from(practitioners)
		.where(eq(practitioners.id, practitionerId));
	const [site] = await missionSites(db, practitionerId);
	return { name, rpps: row?.rpps ?? "", address: site ? addressLine(site) : "", council: "" };
}

const addressLine = (site: {
	addressLine: string | null;
	postcode: string | null;
	town: string | null;
}) =>
	[site.addressLine, [site.postcode, site.town].filter(Boolean).join(" ")]
		.filter(Boolean)
		.join(", ");

/** The locum's profile: who they are, and their page unless they are a student. */
async function locumProfileOf(db: Executor, engagement: EngagementRow) {
	if (!engagement.profileId) return null;
	const [profile] = await db
		.select({ userId: locumProfiles.userId, practitionerId: locumProfiles.practitionerId })
		.from(locumProfiles)
		.where(eq(locumProfiles.id, engagement.profileId));
	return profile ?? null;
}

/**
 * The locum as the contract names them: by their page, or for a student by their licence. The
 * approved one comes first, then what the engagement copied of it.
 */
async function locumPerson(db: Executor, engagement: EngagementRow): Promise<ContractPerson> {
	const profile = await locumProfileOf(db, engagement);
	const until = engagement.studentLicenceUntil;
	if (profile?.practitionerId || !until) {
		return person(db, engagement.locumName, profile?.practitionerId);
	}
	const [licence] = await db
		.select({
			until: locumStudentLicences.expiresOn,
			councilCode: locumStudentLicences.councilCode,
			rpps: locumStudentLicences.rpps,
		})
		.from(locumStudentLicences)
		.where(
			and(
				eq(locumStudentLicences.userId, profile?.userId ?? ""),
				eq(locumStudentLicences.status, "approved"),
			),
		);
	const councilCode = licence?.councilCode ?? engagement.studentCouncilCode;
	const [department] = await db.execute<{ name: string }>(
		sql`select ${departmentName(sql`${councilCode}::text`)} as name`,
	);
	return {
		name: engagement.locumName,
		rpps: licence?.rpps ?? "",
		address: "",
		council: `Conseil départemental de l’Ordre (${department?.name})`,
		licenceUntil: licence?.until ?? until,
	};
}

/**
 * The locum of a draft made again: what they typed stays, what is known of a student is read again
 * (their licence may be renewed, or they may have a page since).
 */
const refreshed = (typed: ContractPerson, known: ContractPerson): ContractPerson =>
	isStudent(typed) || isStudent(known)
		? { ...known, address: typed.address || known.address }
		: typed;

/** Why this person may not sign for their side today, or null. */
export async function signatureRefusal(
	db: Executor,
	input: {
		party: ContractParty;
		engagement: EngagementRow;
		replacedId: number | null;
		nowMs: number;
	},
): Promise<"NOT_THE_SIGNER" | "LICENCE_ENDS" | null> {
	const { party, engagement, replacedId } = input;
	const today = todayIn(engagement.timeZone, input.nowMs);
	const profile = await locumProfileOf(db, engagement);
	const locum = profile && (await locumStanding(db, profile.userId, today, profile.practitionerId));
	// Nobody signs, on either side, a replacement that the student's licence does not cover.
	if (profile && !profile.practitionerId) {
		const until = locum?.licence?.expiresOn;
		if (!locum || (until && until < engagement.endsOn)) return "LICENCE_ENDS";
	}
	const signer =
		party.side === "locum"
			? profile?.userId === party.userId && locum
			: replacedId !== null && (await locumStanding(db, party.userId, today, replacedId));
	return signer ? null : "NOT_THE_SIGNER";
}

/** The page the replacement is for: the mission's practitioner, else the practice's. */
async function replacedPractitionerId(tx: Transaction, engagement: EngagementRow) {
	if (engagement.missionId) {
		const [mission] = await tx
			.select({ practitionerId: locumMissions.practitionerId })
			.from(locumMissions)
			.where(eq(locumMissions.id, engagement.missionId));
		if (mission?.practitionerId) return mission.practitionerId;
	}
	return (await requireReplacedPractitioner(tx, engagement.organizationId ?? "")).id;
}

/** The parties, the days and the place, from the engagement: never typed, never edited. */
export async function engagementFacts(
	db: Executor,
	engagement: EngagementRow,
	replacedId: number | null,
): Promise<Omit<ContractContent, "terms" | "amends">> {
	if (!hasContract(engagement.professionCode)) throw new LocumError("WRONG_PROFESSION");
	const days = await db
		.select({ date: locumEngagementDays.date, part: locumEngagementDays.part })
		.from(locumEngagementDays)
		.where(eq(locumEngagementDays.engagementId, engagement.id))
		.orderBy(asc(locumEngagementDays.date));
	const address = addressLine(engagement);
	const replaced = await person(db, engagement.replacedName, replacedId);
	return {
		profession: engagement.professionCode,
		replaced: { ...replaced, address: replaced.address || address },
		locum: await locumPerson(db, engagement),
		place: [engagement.siteName, address].filter(Boolean).join(", "),
		days: days as LocumDay[],
	};
}

/** The concluded contract a new one would amend: the latest, or none yet. */
export async function latestConcluded(db: Executor, engagementId: string) {
	const [row] = await db
		.select()
		.from(locumContracts)
		.where(
			and(eq(locumContracts.engagementId, engagementId), inArray(locumContracts.status, CONCLUDED)),
		)
		.orderBy(desc(locumContracts.concludedAt), desc(locumContracts.createdAt))
		.limit(1);
	return row ?? null;
}

/**
 * The practice writes its draft: the first contract, an amendment once one is concluded, or the
 * draft in progress (`draft` names it and when it was read).
 */
export async function saveContract(
	db: Database,
	input: {
		party: ContractParty;
		engagementId: string;
		draft: { contractId: string; seenAt: number } | null;
		data: ContractDraft;
		nowMs: number;
	},
): Promise<{ contractId: string; seenAt: number }> {
	return db.transaction(async (tx) => {
		const engagement = await engagementOf(tx, input.party, input.engagementId, true);
		if (engagement.status === "cancelled") throw new LocumError("ENGAGEMENT_CANCELLED");
		if (!hasContract(engagement.professionCode)) throw new LocumError("WRONG_PROFESSION");
		const terms = termsFor(engagement.professionCode, input.data.terms);
		if (!terms) throw new LocumError("CONTRACT_INCOMPLETE");
		const [open] = await tx
			.select()
			.from(locumContracts)
			.where(
				and(eq(locumContracts.engagementId, engagement.id), inArray(locumContracts.status, OPEN)),
			)
			.for("update");

		if (open) {
			if (input.draft?.contractId !== open.id) throw new LocumError("STALE_REVISION");
			if (open.status !== "draft") throw new LocumError("TRANSITION_REFUSED");
			if (open.updatedAt.getTime() !== input.draft.seenAt) throw new LocumError("STALE_REVISION");
			const content = contentOf(open);
			const locum = refreshed(content.locum, await locumPerson(tx, engagement));
			const [saved] = await tx
				.update(locumContracts)
				.set({
					content: {
						...content,
						replaced: { ...content.replaced, ...input.data.details },
						locum,
						terms,
					} satisfies ContractContent,
				})
				.where(eq(locumContracts.id, open.id))
				.returning({ updatedAt: locumContracts.updatedAt });
			if (!saved) throw new Error("Contract not updated");
			return { contractId: open.id, seenAt: saved.updatedAt.getTime() };
		}

		if (input.draft) throw new LocumError("STALE_REVISION");
		const replacedId = await replacedPractitionerId(tx, engagement);
		const amended = await latestConcluded(tx, engagement.id);
		const facts = await engagementFacts(tx, engagement, replacedId);
		const content: ContractContent = {
			...facts,
			replaced: { ...facts.replaced, ...input.data.details },
			locum: amended ? refreshed(contentOf(amended).locum, facts.locum) : facts.locum,
			terms,
			amends: amended?.concludedAt
				? {
						reference: contractReference(amended.id),
						signedOn: todayIn(engagement.timeZone, amended.concludedAt.getTime()),
					}
				: null,
		};
		const [created] = await tx
			.insert(locumContracts)
			.values({
				engagementId: engagement.id,
				amendsId: amended?.id ?? null,
				replacedPractitionerId: replacedId,
				content,
				createdAt: new Date(input.nowMs),
				updatedAt: new Date(input.nowMs),
			})
			.returning({ id: locumContracts.id, updatedAt: locumContracts.updatedAt });
		if (!created) throw new Error("Contract not inserted");
		return { contractId: created.id, seenAt: created.updatedAt.getTime() };
	});
}

/** A new document to sign, stored: the columns it sets, whoever made it necessary. */
async function newVersion(
	contract: ContractRow,
	content: ContractContent,
	nowMs: number,
	store: (contractId: string, bytes: Uint8Array) => Promise<string>,
) {
	const version = contract.version + 1;
	// A PDF's dates have no milliseconds: the stored one must give the same bytes again.
	const proposedAt = new Date(Math.floor(nowMs / 1000) * 1000);
	const { bytes, templateVersion } = await contractPdf(content, {
		date: proposedAt,
		identity: { reference: contractReference(contract.id), version },
	});
	return {
		content,
		version,
		proposedAt,
		templateVersion,
		documentKey: await store(contract.id, bytes),
		documentSha256: sha256(bytes),
	};
}

/** The practice proposes its draft: a document, and its hash, to read and sign. */
export async function proposeContract(
	db: Database,
	input: { party: ContractParty; contractId: string; seenAt: number; nowMs: number },
) {
	await storing((store) =>
		db.transaction(async (tx) => {
			const { engagement, contract } = await lockContract(tx, input.party, input.contractId);
			const status = next(engagement, contract, "propose");
			if (contract.updatedAt.getTime() !== input.seenAt) throw new LocumError("STALE_REVISION");
			const document = await newVersion(contract, contentOf(contract), input.nowMs, store);
			await tx
				.update(locumContracts)
				.set({ ...document, status, changeRequest: null, changeRequestedBy: null })
				.where(eq(locumContracts.id, contract.id));
			await record(tx, { ...contract, version: document.version }, input.party, input.nowMs, {
				kind: "proposed",
				documentSha256: document.documentSha256,
				templateVersion: document.templateVersion,
			});
			await tellOfContract(tx, engagement, "locum", {
				kind: "locum_contract_proposed",
				dedupeKey: `${contract.id}:${document.version}:proposed`,
				nowMs: input.nowMs,
			});
		}),
	);
}

/**
 * The locum gives their address and their council, printed in the contract: a new version, so a
 * signature given before is void.
 */
export async function completeContract(
	db: Database,
	input: {
		party: ContractParty;
		contractId: string;
		version: number;
		details: ContractDetails;
		nowMs: number;
	},
) {
	await storing((store) =>
		db.transaction(async (tx) => {
			const { engagement, contract } = await lockContract(tx, input.party, input.contractId);
			const status = next(engagement, contract, "complete");
			if (contract.version !== input.version) throw new LocumError("STALE_REVISION");
			const content = contentOf(contract);
			const { address, council } = input.details;
			const document = await newVersion(
				contract,
				{
					...content,
					locum: {
						...content.locum,
						address,
						// The council of a student is the one of their reviewed licence, never typed.
						...(isStudent(content.locum) ? {} : { council }),
					},
				},
				input.nowMs,
				store,
			);
			await tx
				.update(locumContracts)
				.set({ ...document, status })
				.where(eq(locumContracts.id, contract.id));
			await record(tx, { ...contract, version: document.version }, input.party, input.nowMs, {
				kind: "completed",
				documentSha256: document.documentSha256,
				templateVersion: document.templateVersion,
			});
			await tellOfContract(tx, engagement, "practice", {
				kind: "locum_contract_completed",
				dedupeKey: `${contract.id}:${document.version}:completed`,
				nowMs: input.nowMs,
			});
		}),
	);
}

/**
 * Either side asks for a change, or takes back what was declared signed on paper: the contract is
 * a draft again and no signature stands. The locum says what to change; the practice edits it.
 */
export async function reopenContract(
	db: Database,
	input: {
		party: ContractParty;
		contractId: string;
		version: number;
		request: string | null;
		nowMs: number;
	},
) {
	await db.transaction(async (tx) => {
		const { engagement, contract } = await lockContract(tx, input.party, input.contractId);
		const status = next(engagement, contract, "reopen");
		if (contract.version !== input.version) throw new LocumError("STALE_REVISION");
		if (contract.status === "signed_on_paper") {
			const [later] = await tx
				.select({ id: locumContracts.id })
				.from(locumContracts)
				.where(
					and(
						eq(locumContracts.amendsId, contract.id),
						inArray(locumContracts.status, [...OPEN, ...CONCLUDED]),
					),
				)
				.limit(1);
			if (later) throw new LocumError("TRANSITION_REFUSED");
		}
		await tx
			.update(locumContracts)
			.set({
				status,
				documentKey: null,
				documentSha256: null,
				concludedAt: null,
				practiceSentOn: null,
				locumSentOn: null,
				councilReminders: 0,
				changeRequest: input.request,
				changeRequestedBy: input.request ? input.party.side : null,
			})
			.where(eq(locumContracts.id, contract.id));
		await record(tx, contract, input.party, input.nowMs, {
			kind: contract.status === "signed_on_paper" ? "reopened" : "change_requested",
		});
		if (input.party.side === "locum") {
			await tellOfContract(tx, engagement, "practice", {
				kind: "locum_contract_change",
				dedupeKey: `${contract.id}:${contract.version}:change`,
				nowMs: input.nowMs,
			});
		}
	});
}

/** The practice gives up a contract nobody is bound by yet. */
export async function voidContract(
	db: Database,
	input: { party: ContractParty; contractId: string; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const { engagement, contract } = await lockContract(tx, input.party, input.contractId);
		const status = next(engagement, contract, "void");
		await tx
			.update(locumContracts)
			.set({ status, documentKey: null, documentSha256: null })
			.where(eq(locumContracts.id, contract.id));
		await record(tx, contract, input.party, input.nowMs, { kind: "voided" });
	});
}

/** The signatures given on a version, the practice's first. */
async function signaturesOf(db: Executor, contractId: string, version: number) {
	const rows = await db
		.select()
		.from(locumContractEvents)
		.where(
			and(
				eq(locumContractEvents.contractId, contractId),
				eq(locumContractEvents.version, version),
				eq(locumContractEvents.kind, "signed"),
				isNotNull(locumContractEvents.signerName),
			),
		)
		.orderBy(desc(locumContractEvents.side));
	return rows.map((row) => ({
		side: row.side as ContractSide,
		name: row.signerName ?? "",
		at: row.at,
		mfaVerifiedAt: row.mfaVerifiedAt ?? row.at,
	}));
}

/**
 * A simple electronic signature (eIDAS, art. 25): the person named in the contract, their second
 * factor checked a moment ago, types their name under the document whose hash they were shown. The
 * second signature makes the final PDF, stored with the first one's.
 */
export async function signContract(
	db: Database,
	input: {
		party: ContractParty;
		contractId: string;
		documentSha256: string;
		name: string;
		mfaVerifiedAt: Date;
		nowMs: number;
	},
): Promise<{ status: ContractStatus }> {
	const { party, nowMs } = input;
	if (nowMs - input.mfaVerifiedAt.getTime() > LOCUM_LIMITS.signatureMfaMinutes * 60_000) {
		throw new LocumError("MFA_STALE");
	}
	return storing((store) =>
		db.transaction(async (tx) => {
			const { engagement, contract } = await lockContract(tx, party, input.contractId);
			const status = next(engagement, contract, "sign");
			if (contract.documentSha256 !== input.documentSha256) throw new LocumError("STALE_REVISION");
			const content = contentOf(contract);
			const signer = party.side === "practice" ? content.replaced : content.locum;
			if (engagement.studentLicenceUntil && engagement.profileId) {
				// A licence is not revoked while a signature relies on it.
				await tx.execute(sql`
					select 1 from locum.student_licences l
					join locum.profiles f on f.user_id = l.user_id and f.id = ${engagement.profileId}::uuid
					where l.status = 'approved' for share of l
				`);
			}
			const refusal = await signatureRefusal(tx, {
				party,
				engagement,
				replacedId: contract.replacedPractitionerId,
				nowMs,
			});
			if (refusal) throw new LocumError(refusal);
			if (isIncomplete(content)) throw new LocumError("CONTRACT_INCOMPLETE");
			if (!isSameName(input.name, signer.name)) throw new LocumError("SIGNER_NAME");
			const { proposedAt, templateVersion } = contract;
			if (!proposedAt || !templateVersion) throw new Error("A proposed contract has a document");
			const identity = { reference: contractReference(contract.id), version: contract.version };
			const shown = await contractPdf(content, { date: proposedAt, identity });
			if (sha256(shown.bytes) !== contract.documentSha256)
				throw new LocumError("CONTRACT_OUTDATED");

			const given = await signaturesOf(tx, contract.id, contract.version);
			if (given.some(({ side }) => side === party.side)) throw new LocumError("TRANSITION_REFUSED");
			await record(tx, contract, party, nowMs, {
				kind: "signed",
				documentSha256: contract.documentSha256,
				templateVersion,
				signerName: input.name,
				mfaVerifiedAt: input.mfaVerifiedAt,
			});
			if (status !== "signed") {
				await tx.update(locumContracts).set({ status }).where(eq(locumContracts.id, contract.id));
				await tellOfContract(tx, engagement, otherParty(party.side), {
					kind: "locum_contract_partly_signed",
					dedupeKey: `${contract.id}:${contract.version}:partly_signed`,
					nowMs,
				});
				return { status };
			}

			const { bytes } = await contractPdf(content, {
				date: new Date(nowMs),
				identity,
				signed: {
					documentSha256: contract.documentSha256,
					signatures: await signaturesOf(tx, contract.id, contract.version),
				},
			});
			await tx
				.update(locumContracts)
				.set({
					status,
					concludedAt: new Date(nowMs),
					signedKey: await store(contract.id, bytes),
					signedSha256: sha256(bytes),
				})
				.where(eq(locumContracts.id, contract.id));
			for (const side of ["practice", "locum"] as const) {
				await tellOfContract(tx, engagement, side, {
					kind: "locum_contract_signed",
					dedupeKey: `${contract.id}:signed`,
					nowMs,
				});
			}
			return { status };
		}),
	);
}

/** Whether something a council expects is still missing from the parties' details. */
export function isIncomplete({ replaced, locum }: Pick<ContractContent, "replaced" | "locum">) {
	return [replaced, locum].some(({ address, council }) => !address || !council);
}

/** "We signed on paper": ends the workflow on one side's word, which the other may take back. */
export async function declarePaperSignature(
	db: Database,
	input: { party: ContractParty; contractId: string; version: number; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const { engagement, contract } = await lockContract(tx, input.party, input.contractId);
		const status = next(engagement, contract, "paper");
		if (contract.version !== input.version) throw new LocumError("STALE_REVISION");
		await tx
			.update(locumContracts)
			.set({ status, concludedAt: new Date(input.nowMs) })
			.where(eq(locumContracts.id, contract.id));
		await record(tx, contract, input.party, input.nowMs, { kind: "signed_on_paper" });
	});
}

/** A side says when it sent the contract to its council (null: not yet), which ends its reminders. */
export async function markSentToCouncil(
	db: Database,
	input: { party: ContractParty; contractId: string; sentOn: LocalDate | null; nowMs: number },
) {
	await db.transaction(async (tx) => {
		const { engagement, contract } = await lockContract(tx, input.party, input.contractId);
		// A student is registered with no council: the replaced practitioner sends it to theirs.
		const asStudent = input.party.side === "locum" && isStudent(contentOf(contract).locum);
		if (asStudent || !CONCLUDED.includes(statusOf(contract))) {
			throw new LocumError("TRANSITION_REFUSED");
		}
		const { sentOn } = input;
		if (sentOn && sentOn > todayIn(engagement.timeZone, input.nowMs)) {
			throw new LocumError("INVALID_DAYS");
		}
		await tx
			.update(locumContracts)
			.set(input.party.side === "practice" ? { practiceSentOn: sentOn } : { locumSentOn: sentOn })
			.where(eq(locumContracts.id, contract.id));
		if (sentOn) await record(tx, contract, input.party, input.nowMs, { kind: "sent_to_council" });
	});
}

/**
 * A side keeps this replacement past the retention, with its contracts, statements and fee notes,
 * or no longer. Said on the concluded contracts: without one, nothing is kept longer.
 */
export async function keepContracts(
	db: Database,
	input: { party: ContractParty; engagementId: string; keep: boolean },
) {
	await db.transaction(async (tx) => {
		const engagement = await engagementOf(tx, input.party, input.engagementId, true);
		await tx
			.update(locumContracts)
			.set(
				input.party.side === "practice"
					? { practiceKeeps: input.keep }
					: { locumKeeps: input.keep },
			)
			.where(
				and(
					eq(locumContracts.engagementId, engagement.id),
					inArray(locumContracts.status, CONCLUDED),
				),
			);
	});
}

/** The contracts of a replacement a side may know of: not a draft the locum was never shown. */
export const visibleContracts = (engagementId: string, side: ContractSide) =>
	and(
		eq(locumContracts.engagementId, engagementId),
		side === "practice" ? undefined : gt(locumContracts.version, 0),
	);

/**
 * Settles what the caller was told of the contracts they have on screen, so that no e-mail
 * follows. Locked, and only if none moved since they were read: what came since is still to be seen.
 */
export async function markContractsRead(
	db: Database,
	input: { party: ContractParty; engagementId: string; seenAt: number },
) {
	await db.transaction(async (tx) => {
		const engagement = await engagementOf(tx, input.party, input.engagementId, true);
		const rows = await tx
			.select({ updatedAt: locumContracts.updatedAt })
			.from(locumContracts)
			.where(visibleContracts(engagement.id, input.party.side));
		if (rows.some(({ updatedAt }) => updatedAt.getTime() > input.seenAt)) return;
		await markPathRead(tx, input.party.userId, contractPath(engagement.id));
	});
}

/**
 * The PDF a side may read: the signed one, or the version as it was proposed (`unsigned`), which
 * is what the printed hash is about. Null when there is none to show.
 */
export async function contractFile(
	db: Database,
	input: { party: ContractParty; contractId: string; unsigned: boolean },
): Promise<{ name: string; bytes: Uint8Array } | null> {
	const [contract] = await db
		.select()
		.from(locumContracts)
		.where(eq(locumContracts.id, input.contractId));
	if (!contract) return null;
	await engagementOf(db, input.party, contract.engagementId);
	const key = (!input.unsigned && contract.signedKey) || contract.documentKey;
	const bytes = key && (await readDocument(contract.id, key));
	if (!bytes) return null;
	const signed = key === contract.signedKey;
	const reference = contractReference(contract.id).toLowerCase();
	return { name: `contrat-${reference}-v${contract.version}${signed ? "-signe" : ""}.pdf`, bytes };
}

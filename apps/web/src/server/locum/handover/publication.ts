import "server-only";
import { wholeDayRuns } from "@apercura/core/locum";
import { absencePhase, SCHEDULE_LIMITS } from "@apercura/core/schedule";
import type { Database } from "@apercura/db";
import { locumEngagements, locumMissions, practitionerAbsences } from "@apercura/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { practitionerTransaction } from "~/server/booking/locks";
import type { Transaction } from "~/server/db-executor";
import { requireReplacedPractitioner } from "../eligibility";
import { LocumError } from "../errors";
import { engagementDays, lockConfirmed, lockEngagement } from "./engagement";

/*
 * The replacement on the replaced practitioner's page. The absence is the one the owner enters at
 * /pro/horaires, existing or created here: publishing only links it to the engagement. The name is
 * read from there on every rendering (public-name.ts), so whatever breaks the link or the consent
 * removes it; the callers expire the pages returned.
 */

/**
 * Whether the locum agrees to their name being printed on the practice's page. Taking it back is
 * always possible: the absences stay, which the practice owns, and name nobody any more.
 */
export async function setNameConsent(
	db: Database,
	input: { userId: string; engagementId: string; consent: boolean; nowMs: number },
): Promise<{ practitionerIds: number[] }> {
	const ref = {
		party: { side: "locum", userId: input.userId } as const,
		engagementId: input.engagementId,
		nowMs: input.nowMs,
	};
	return db.transaction(async (tx) => {
		const engagement = input.consent ? await lockConfirmed(tx, ref) : await lockEngagement(tx, ref);
		await tx
			.update(locumEngagements)
			.set({
				nameConsentAt: input.consent ? (engagement.nameConsentAt ?? new Date(input.nowMs)) : null,
			})
			.where(eq(locumEngagements.id, engagement.id));
		return {
			practitionerIds: input.consent ? [] : await unlinkAbsences(tx, [engagement.id]),
		};
	});
}

/** The absences printed with some engagements become plain ones. Returns whose pages they are on. */
export async function unlinkAbsences(
	tx: Transaction,
	engagementIds: readonly string[],
): Promise<number[]> {
	if (engagementIds.length === 0) return [];
	const rows = await tx
		.update(practitionerAbsences)
		.set({ engagementId: null, enteredForEngagement: false })
		.where(inArray(practitionerAbsences.engagementId, [...engagementIds]))
		.returning({ practitionerId: practitionerAbsences.practitionerId });
	return [...new Set(rows.map((row) => row.practitionerId))];
}

/**
 * Prints the replacement on the page, for the whole days still to come. Each run of consecutive
 * days takes the absence that covers it, else enters one; an absence that covers only some of its
 * days is the owner's to correct. Online booking stays open on the absences entered here: the locum
 * receives the patients.
 */
export async function publishReplacement(
	db: Database,
	input: { organizationId: string; engagementId: string; userId: string; nowMs: number },
): Promise<{ practitionerIds: number[] }> {
	const { organizationId, engagementId, userId, nowMs } = input;
	const { id: practitionerId } = await requireReplacedPractitioner(db, organizationId);
	return practitionerTransaction(db, practitionerId, async (tx) => {
		const engagement = await lockConfirmed(tx, {
			party: { side: "practice", organizationId },
			engagementId,
			nowMs,
		});
		if (!engagement.nameConsentAt) throw new LocumError("CONSENT_REQUIRED");
		const runs = wholeDayRuns(await engagementDays(tx, engagementId)).filter(
			(run) => run.endsOn >= engagement.today,
		);
		if (runs.length === 0) throw new LocumError("NO_WHOLE_DAY");
		const [mission] = engagement.missionId
			? await tx
					.select({ siteId: locumMissions.siteId })
					.from(locumMissions)
					.where(eq(locumMissions.id, engagement.missionId))
			: [];
		const siteId = mission?.siteId ?? null;
		const existing = await tx
			.select()
			.from(practitionerAbsences)
			.where(eq(practitionerAbsences.practitionerId, practitionerId));
		/** A leave from every place speaks for the replaced one as well. */
		const there = existing.filter(
			(absence) => absence.siteId === null || absence.siteId === siteId,
		);
		const linked = new Set<number>();
		const entered: typeof runs = [];
		for (const run of runs) {
			const covering = there.find(
				(absence) => absence.startsOn <= run.startsOn && absence.endsOn >= run.endsOn,
			);
			if (covering) {
				if (covering.engagementId && covering.engagementId !== engagementId) {
					throw new LocumError("ABSENCE_TAKEN");
				}
				linked.add(covering.id);
			} else if (
				there.some((absence) => absence.startsOn <= run.endsOn && absence.endsOn >= run.startsOn)
			) {
				throw new LocumError("ABSENCE_OVERLAP");
			} else {
				entered.push(run);
			}
		}
		if (existing.length + entered.length > SCHEDULE_LIMITS.absences) {
			throw new LocumError("ABSENCE_LIMIT");
		}
		if (linked.size > 0) {
			await tx
				.update(practitionerAbsences)
				.set({ engagementId })
				.where(inArray(practitionerAbsences.id, [...linked]));
		}
		if (entered.length > 0) {
			await tx.insert(practitionerAbsences).values(
				entered.map((run) => ({
					...run,
					practitionerId,
					siteId,
					blocksBooking: false,
					createdBy: userId,
					displayedPhase: absencePhase(run, engagement.today),
					engagementId,
					enteredForEngagement: true,
				})),
			);
		}
		return { practitionerIds: [practitionerId] };
	});
}

/** Takes the replacement off the page: the absences it entered go, the owner's own ones stay. */
export async function unpublishReplacement(
	db: Database,
	input: { organizationId: string; engagementId: string; nowMs: number },
): Promise<{ practitionerIds: number[] }> {
	return db.transaction(async (tx) => {
		const engagement = await lockEngagement(tx, {
			party: { side: "practice", organizationId: input.organizationId },
			engagementId: input.engagementId,
			nowMs: input.nowMs,
		});
		const deleted = await tx
			.delete(practitionerAbsences)
			.where(
				and(
					eq(practitionerAbsences.engagementId, engagement.id),
					eq(practitionerAbsences.enteredForEngagement, true),
				),
			)
			.returning({ practitionerId: practitionerAbsences.practitionerId });
		const unlinked = await unlinkAbsences(tx, [engagement.id]);
		return {
			practitionerIds: [...new Set([...deleted.map((row) => row.practitionerId), ...unlinked])],
		};
	});
}

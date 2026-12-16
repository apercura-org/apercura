import "server-only";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import type { VoiceLanguage } from "@apercura/core/voice";
import type { Database } from "@apercura/db";
import { calendars, practitioners, voiceAssistants, voiceCalls } from "@apercura/db/schema";
import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { getTaxonomyLabels } from "~/lib/labels";
import { inBookingMarket } from "~/server/booking/config";
import type { Executor } from "~/server/db-executor";
import { normalizePatientPhone } from "~/server/phi";
import { voiceBilling } from "./billing";
import { VOICE_COUNTRY } from "./enabled";
import { VoiceError } from "./errors";

/** The settings a practice edits. */
export interface AssistantSettings {
	enabled: boolean;
	/** Null: the name on the page. */
	practiceName: string | null;
	language: VoiceLanguage;
	mayBook: boolean;
	mayCancel: boolean;
	mayTakeMessages: boolean;
	mayTakeHomeVisits: boolean;
	/** E.164. */
	transferNumber: string | null;
	keepTranscripts: boolean;
	transcriptDays: number;
}

/** Before a practice saves anything: off, and nothing kept. */
const DEFAULTS: AssistantSettings = {
	enabled: false,
	practiceName: null,
	language: "fr",
	mayBook: true,
	mayCancel: true,
	mayTakeMessages: true,
	mayTakeHomeVisits: false,
	transferNumber: null,
	keepTranscripts: false,
	transcriptDays: 30,
};

export interface Assistant {
	organizationId: string;
	practitionerId: number;
	slug: string;
	settings: AssistantSettings;
	/** Null until the settings are saved once. */
	lineId: string | null;
	/** The name the opening sentence says. */
	spokenName: string;
	/** Time zone of the practice's calendars. */
	timeZone: string;
	/** Whether an agenda is open online: without one there is nothing to book. */
	agendaOpen: boolean;
}

/**
 * The assistant of a practice, by its organization or by the line its worker names. Only while
 * the page is claimed and still belongs to the practice: an assistant never speaks for a page
 * its owner left.
 */
export async function findAssistant(
	db: Executor,
	by: { organizationId: string } | { lineId: string },
): Promise<Assistant> {
	const [row] = await db
		.select({
			organizationId: practitioners.ownerOrgId,
			practitionerId: practitioners.id,
			slug: practitioners.slug,
			titleCode: practitioners.titleCode,
			firstName: practitioners.firstName,
			lastName: practitioners.lastName,
			saved: voiceAssistants,
		})
		.from(practitioners)
		.leftJoin(
			voiceAssistants,
			and(
				eq(voiceAssistants.organizationId, practitioners.ownerOrgId),
				eq(voiceAssistants.practitionerId, practitioners.id),
			),
		)
		.where(
			and(
				"lineId" in by
					? eq(voiceAssistants.lineId, by.lineId)
					: eq(practitioners.ownerOrgId, by.organizationId),
				isNotNull(practitioners.ownerOrgId),
				eq(practitioners.claimStatus, "claimed"),
				eq(practitioners.country, VOICE_COUNTRY),
				// A structure owns a page too, and has no agenda.
				ne(practitioners.idScheme, FR_FINESS_SCHEME),
			),
		)
		.orderBy(desc(isNotNull(voiceAssistants.lineId)), asc(practitioners.id))
		.limit(1);
	if (!row?.organizationId) throw new VoiceError("NOT_FOUND");
	const [calendar] = await db
		.select({ timeZone: calendars.timeZone, status: calendars.status })
		.from(calendars)
		.where(
			and(
				eq(calendars.organizationId, row.organizationId),
				eq(calendars.practitionerId, row.practitionerId),
				inBookingMarket(),
			),
		)
		.orderBy(desc(sql`${calendars.status} = 'open'`), asc(calendars.createdAt))
		.limit(1);
	const settings: AssistantSettings = row.saved
		? {
				enabled: row.saved.enabled,
				practiceName: row.saved.practiceName,
				language: row.saved.language as VoiceLanguage,
				mayBook: row.saved.mayBook,
				mayCancel: row.saved.mayCancel,
				mayTakeMessages: row.saved.mayTakeMessages,
				mayTakeHomeVisits: row.saved.mayTakeHomeVisits,
				transferNumber: row.saved.transferNumber,
				keepTranscripts: row.saved.keepTranscripts,
				transcriptDays: row.saved.transcriptDays,
			}
		: DEFAULTS;
	return {
		organizationId: row.organizationId,
		practitionerId: row.practitionerId,
		slug: row.slug,
		settings,
		lineId: row.saved?.lineId ?? null,
		spokenName:
			settings.practiceName ?? (await getTaxonomyLabels(settings.language)).personName(row),
		timeZone: calendar?.timeZone ?? "Europe/Paris",
		agendaOpen: calendar?.status === "open",
	};
}

/**
 * Saves the settings. Turning transcripts off erases those already kept: the practice said that
 * it no longer wants them, and so it goes for a shorter time. Only switching the assistant on takes
 * a subscription: one that is on can still be changed, and switched off.
 */
export async function saveAssistant(
	db: Database,
	organizationId: string,
	/** The transfer number as it was typed. */
	input: AssistantSettings,
	nowMs: number,
): Promise<void> {
	const { practitionerId, settings: saved } = await findAssistant(db, { organizationId });
	if (input.enabled && !saved.enabled && !(await voiceBilling.allowed(db, organizationId, nowMs))) {
		throw new VoiceError("NOT_ALLOWED");
	}
	const transferNumber =
		input.transferNumber === null ? null : normalizePatientPhone(input.transferNumber);
	if (input.transferNumber !== null && transferNumber === null) {
		throw new VoiceError("INVALID_PHONE");
	}
	const values = { ...input, transferNumber, practitionerId, updatedAt: new Date(nowMs) };
	await db.transaction(async (tx) => {
		await tx
			.insert(voiceAssistants)
			.values({ organizationId, ...values })
			.onConflictDoUpdate({ target: voiceAssistants.organizationId, set: values });
		if (!input.keepTranscripts) {
			await tx
				.update(voiceCalls)
				.set({ conversationEnc: null, transcriptUntil: null })
				.where(
					and(eq(voiceCalls.organizationId, organizationId), isNotNull(voiceCalls.transcriptUntil)),
				);
			return;
		}
		await tx
			.update(voiceCalls)
			.set({
				transcriptUntil: sql`least(${voiceCalls.transcriptUntil}, ${voiceCalls.endedAt} + make_interval(days => ${input.transcriptDays}))`,
			})
			.where(
				and(eq(voiceCalls.organizationId, organizationId), isNotNull(voiceCalls.transcriptUntil)),
			);
	});
}

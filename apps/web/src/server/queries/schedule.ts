import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "../cache-tags";
import { getSql } from "../db";
import { type PractitionerSchedule, readSchedules } from "../schedule/read";
import type { PractitionerPayload } from "./types";

/*
 * Opening hours and absences on the public pages. Cached beside the page's read model, never in
 * it: the import counts the pages whose payload changes (its circuit breakers), and what is shown
 * here changes with the day.
 *
 * On time without a visit: `jobs:tick absences` expires the `schedule` tag on the day an absence
 * is announced, starts or ends. An entry that holds one also lives for an hour only, for an
 * installation whose jobs cannot reach the app (no REVALIDATE_SECRET).
 */

/**
 * What the owner of a claimed and published page states about their presence, or null. The page's
 * own payload decides first, so the pages nobody claimed (nearly all) read nothing more.
 */
export async function getPractitionerSchedule(
	payload: Pick<PractitionerPayload, "id" | "claimStatus" | "profile">,
): Promise<PractitionerSchedule | null> {
	if (payload.claimStatus !== "claimed" || payload.profile === null) return null;
	return cachedSchedule(payload.id);
}

async function cachedSchedule(practitionerId: number): Promise<PractitionerSchedule | null> {
	"use cache";
	cacheTag(
		cacheTags.schedule(practitionerId),
		cacheTags.practitioner(practitionerId),
		cacheTags.coarse.practitioner,
	);
	const [schedule] = await readSchedules(getSql(), [practitionerId], Date.now());
	if (schedule?.changesWithDay) cacheLife("hours");
	else cacheLife("max");
	return schedule ?? null;
}

/**
 * Of the practitioners listed, those away from every one of their places today, with the last day
 * of it. An owner's edit expires the practitioners' tags; the day's changes the `schedule` tag,
 * taken only for those who have an absence.
 */
export async function getAwayDates(ids: number[]): Promise<Record<number, string>> {
	"use cache";
	cacheTag(cacheTags.coarse.practitioner, ...ids.map((id) => cacheTags.practitioner(id)));
	const schedules = await readSchedules(getSql(), ids, Date.now());
	const changing = schedules.filter((schedule) => schedule.changesWithDay);
	for (const { practitionerId } of changing) cacheTag(cacheTags.schedule(practitionerId));
	if (changing.length > 0) cacheLife("hours");
	else cacheLife("weeks");
	return awayDatesOf(schedules);
}

/** {@link getAwayDates} for a search, which is never cached. */
export async function readAwayDates(ids: readonly number[]): Promise<Record<number, string>> {
	return awayDatesOf(await readSchedules(getSql(), ids, Date.now()));
}

const awayDatesOf = (schedules: readonly PractitionerSchedule[]): Record<number, string> =>
	Object.fromEntries(
		schedules.flatMap(({ practitionerId, awayUntil }) =>
			awayUntil ? [[practitionerId, awayUntil]] : [],
		),
	);

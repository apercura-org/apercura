import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "../cache-tags";
import { getSql } from "../db";
import { type PlaceNewPatients, type PractitionerSchedule, readSchedules } from "../schedule/read";
import type { PractitionerPayload } from "./types";

/*
 * What an owner states about their presence, on the public pages. Cached beside the page's read
 * model, never in it: the import counts the pages whose payload changes (its circuit breakers),
 * and what is shown here changes with the day.
 *
 * On time without a visit: `jobs:tick absences` expires the `schedule` tag on the day an absence
 * is announced, starts or ends, and each day at midnight at a place whose hours the page prints by
 * date; `jobs:tick new-patients` when a statement about new patients was not confirmed in time. An
 * entry that holds an absence also lives for an hour only, a page's none past the next midnight
 * of its places, and none outlives the statements it holds, for an installation whose jobs cannot
 * reach the app (no REVALIDATE_SECRET).
 */

const HOUR = 3_600;
const DAY = 24 * HOUR;

/**
 * The cache life of an entry holding `schedules`; `otherwise` when nothing in it changes by
 * itself. Called in the cached function, whose entry it is about. `dated`: the entry prints the
 * places' days by date, which move on at their midnight.
 */
function cacheUntilChange(
	schedules: readonly PractitionerSchedule[],
	otherwise: "max" | "weeks",
	dated = false,
) {
	const changesWithDay = schedules.some((schedule) => schedule.changesWithDay);
	const lapses = schedules.flatMap(({ newPatientsUntil, daysUntil }) => [
		...(newPatientsUntil === null ? [] : [newPatientsUntil]),
		...(dated && daysUntil !== null ? [daysUntil] : []),
	]);
	if (lapses.length === 0) {
		if (changesWithDay) cacheLife("hours");
		else if (otherwise === "max") cacheLife("max");
		else cacheLife("weeks");
		return;
	}
	// Gone an hour after its statement, or its places' midnight, at the latest: Next.js keeps no
	// shorter entry in a page.
	const left = Math.max(Math.floor((Math.min(...lapses) - Date.now()) / 1000), HOUR);
	cacheLife({
		stale: 300,
		revalidate: Math.min(Math.floor(left / 2), changesWithDay ? HOUR : DAY),
		expire: Math.min(left, changesWithDay ? DAY : 30 * DAY),
	});
}

/**
 * What the owner of a claimed and published page states about their presence, or null. The page's
 * own payload decides first, so the pages nobody claimed (nearly all) read nothing more.
 */
export async function getPractitionerSchedule(
	payload: Pick<PractitionerPayload, "id" | "claimStatus" | "profile">,
): Promise<PractitionerSchedule | null> {
	if (payload.claimStatus !== "claimed" || payload.profile === null) return null;
	return getPageSchedule(payload.id);
}

/** The same for a page known to be claimed and published (a structure's). */
export async function getPageSchedule(
	practitionerId: number,
): Promise<PractitionerSchedule | null> {
	"use cache";
	cacheTag(
		cacheTags.schedule(practitionerId),
		cacheTags.practitioner(practitionerId),
		cacheTags.coarse.practitioner,
	);
	const [schedule] = await readSchedules(getSql(), [practitionerId], Date.now());
	// The link to a locum's page follows that page: online, taken down or moved. A student has none.
	const locums = (schedule?.absences ?? []).flatMap(({ replacement }) =>
		replacement?.practitionerId ? [cacheTags.practitioner(replacement.practitionerId)] : [],
	);
	if (locums.length > 0) cacheTag(...locums);
	cacheUntilChange(schedule ? [schedule] : [], "max", true);
	return schedule ?? null;
}

/** What a result card prints of its practitioner's schedule. */
export type ResultSchedule = {
	/** Last day of the absence that covers every place today, else null. */
	awayUntil: string | null;
	/** By place: a card prints the one of the place it shows. */
	newPatients: PlaceNewPatients[];
};

/**
 * Of the practitioners listed, those away from every one of their places today and those who say
 * whether they take new patients. An owner's edit expires the practitioners' tags; time changes
 * the `schedule` tag, taken only for those it can change something for.
 */
export async function getResultSchedules(ids: number[]): Promise<Record<number, ResultSchedule>> {
	"use cache";
	cacheTag(cacheTags.coarse.practitioner, ...ids.map((id) => cacheTags.practitioner(id)));
	const schedules = await readSchedules(getSql(), ids, Date.now());
	for (const { practitionerId, changesWithDay, newPatientsUntil } of schedules) {
		if (changesWithDay || newPatientsUntil !== null) cacheTag(cacheTags.schedule(practitionerId));
	}
	cacheUntilChange(schedules, "weeks");
	return resultSchedulesOf(schedules);
}

/** {@link getResultSchedules} for a search, which is never cached. */
export async function readResultSchedules(
	ids: readonly number[],
): Promise<Record<number, ResultSchedule>> {
	return resultSchedulesOf(await readSchedules(getSql(), ids, Date.now()));
}

const resultSchedulesOf = (
	schedules: readonly PractitionerSchedule[],
): Record<number, ResultSchedule> =>
	Object.fromEntries(
		schedules.flatMap(({ practitionerId, awayUntil, newPatients }) =>
			awayUntil || newPatients.length > 0 ? [[practitionerId, { awayUntil, newPatients }]] : [],
		),
	);

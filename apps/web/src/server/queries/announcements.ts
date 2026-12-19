import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { announcementsShown } from "../announcements/config";
import { readAnnouncements, type ShownAnnouncement } from "../announcements/read";
import { cacheTags } from "../cache-tags";
import { getSql } from "../db";
import type { PractitionerPayload } from "./types";

/*
 * A practitioner's announcements, on the public pages. Cached beside the page's read model, never
 * in it, as the opening hours and absences are (`./schedule.ts`): what shows changes with the day.
 *
 * On time without a visit: `jobs:tick announcements` expires the `announcements` tag on the day
 * one starts and the day after one ends. An entry that holds one still to come or shown also lives
 * for an hour only, for an installation whose jobs cannot reach the app (no REVALIDATE_SECRET).
 */

/**
 * What the owner of a claimed and published page announces today, in the order the page prints
 * them; nothing with FEATURE_ANNOUNCEMENTS off or outside the market that has them. The page's own
 * payload decides first, so the pages nobody claimed (nearly all) read nothing more.
 */
export async function getPractitionerAnnouncements(
	payload: Pick<PractitionerPayload, "id" | "claimStatus" | "profile" | "country">,
): Promise<ShownAnnouncement[]> {
	if (payload.claimStatus !== "claimed" || payload.profile === null) return [];
	if (!announcementsShown(payload.country)) return [];
	return getPageAnnouncements(payload.id);
}

async function getPageAnnouncements(practitionerId: number): Promise<ShownAnnouncement[]> {
	"use cache";
	cacheTag(
		cacheTags.announcements(practitionerId),
		cacheTags.practitioner(practitionerId),
		cacheTags.coarse.practitioner,
	);
	const found = await readAnnouncements(getSql(), practitionerId, Date.now());
	if (found?.changesWithDay) cacheLife("hours");
	else cacheLife("max");
	return found?.shown ?? [];
}

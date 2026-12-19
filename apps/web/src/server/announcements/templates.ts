import type { AnnouncementKind } from "@apercura/core/announcements";

/**
 * The ready-made announcements the editor offers (`Announcements.templates` holds their words):
 * practical notices only, never advice of the practitioner's own.
 */
export const ANNOUNCEMENT_TEMPLATES = [
	{ id: "moving", kind: "info", days: 30, pinned: false },
	{ id: "messages", kind: "info", days: null, pinned: false },
	{ id: "heatwave", kind: "urgent", days: 14, pinned: false },
	{ id: "emergency", kind: "info", days: null, pinned: true },
] as const satisfies readonly {
	id: string;
	kind: AnnouncementKind;
	days: number | null;
	pinned: boolean;
}[];

/**
 * Announcements: short practical notices the owner of a claimed page posts for patients ("the
 * practice moves to the second floor on 3 March", "leave your name, birth date and phone on the
 * answering machine"). Pure rules shared by the editor, the server and every surface that prints
 * them.
 *
 * The body allows a little Markdown and nothing else: `**bold**`, `[a link](https://…)` or
 * `[a link](/a/page/of/this/site)`, paragraphs separated by a blank line and line breaks. Every
 * other character is text. The parser returns a tree of plain strings, which each surface prints
 * with its own escaping (React on the pages, `html` on the practice sites): no HTML ever leaves it.
 */
import { hasHtml, normalizePlainText } from "./profile";
import { parseLocalDate } from "./time";

export const ANNOUNCEMENT_KINDS = ["info", "closure", "urgent"] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

export const ANNOUNCEMENT_LIMITS = {
	/** Characters of a title. */
	title: 80,
	/** Characters of a body, Markdown included. */
	body: 600,
	/** Announcements current or to come on one page at a time. */
	active: 5,
	/** Months an announcement may last, from its first day. */
	months: 6,
	/** Characters of a link's target. */
	href: 300,
} as const;

/** Days an announcement that runs at most this long prints its last day ("until 14 July"). */
export const ANNOUNCEMENT_SHORT_DAYS = 31;

/** A piece of a line of the body. */
export type AnnouncementInline =
	| { type: "text"; text: string }
	| { type: "strong"; text: string }
	| { type: "link"; text: string; href: string };

/** A line of the body, its pieces in order. */
export type AnnouncementLine = AnnouncementInline[];

/** A paragraph of the body, its lines in order. */
export type AnnouncementParagraph = AnnouncementLine[];

/** The body's text as the editor saves it: trimmed lines, at most one blank line in a row. */
export const normalizeAnnouncementBody = (value: string): string =>
	normalizePlainText(value, { multiline: true });

/** A title's text as the editor saves it: one line, trimmed. */
export const normalizeAnnouncementTitle = (value: string): string => normalizePlainText(value);

const HOST = /^[a-z\d-]+(\.[a-z\d-]+)+$/i;

/**
 * The target a link may have, or null: an `https` address with a host and no credentials, or a
 * path of the site itself (`/fr/guides/…`), never `//host` nor anything with a space or a
 * backslash. Absolute addresses come back as the URL parser writes them.
 */
export function announcementHref(target: string): string | null {
	if (target.length === 0 || target.length > ANNOUNCEMENT_LIMITS.href) return null;
	if (/[\s\\<>"'`]/.test(target)) return null;
	if (target.startsWith("/")) return target.startsWith("//") ? null : target;
	if (!/^https:\/\//i.test(target)) return null;
	let url: URL;
	try {
		url = new URL(target);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.username || url.password || !HOST.test(url.hostname)) {
		return null;
	}
	return url.href;
}

/** A link `[label](target)` starting at `start` (its `[`), whether its target is allowed or not. */
function linkAt(
	line: string,
	start: number,
): { end: number; text: string; target: string; href: string | null } | null {
	const close = line.indexOf("](", start + 1);
	if (close === -1) return null;
	const text = line.slice(start + 1, close);
	if (text.trim().length === 0 || text.includes("[") || text.includes("]")) return null;
	const end = line.indexOf(")", close + 2);
	if (end === -1) return null;
	const target = line.slice(close + 2, end);
	if (target.length === 0 || /\s/.test(target)) return null;
	return { end: end + 1, text, target, href: announcementHref(target) };
}

/** Bold text `**…**` starting at `start`, on one line, neither empty nor padded with spaces. */
function strongAt(line: string, start: number): { end: number; text: string } | null {
	if (!line.startsWith("**", start)) return null;
	const close = line.indexOf("**", start + 2);
	if (close === -1) return null;
	const text = line.slice(start + 2, close);
	if (text.length === 0 || text.trim() !== text) return null;
	return { end: close + 2, text };
}

/** The pieces of one line: a single pass, no regular expression over the whole line. */
function parseLine(line: string): AnnouncementLine {
	const pieces: AnnouncementLine = [];
	let text = "";
	const flush = () => {
		if (text) pieces.push({ type: "text", text });
		text = "";
	};
	let index = 0;
	while (index < line.length) {
		const character = line.charAt(index);
		if (character === "[") {
			const link = linkAt(line, index);
			if (link?.href) {
				flush();
				pieces.push({ type: "link", text: link.text, href: link.href });
				index = link.end;
				continue;
			}
		} else if (character === "*") {
			const strong = strongAt(line, index);
			if (strong) {
				flush();
				pieces.push({ type: "strong", text: strong.text });
				index = strong.end;
				continue;
			}
		}
		text += character;
		index += 1;
	}
	flush();
	return pieces;
}

/**
 * The body as paragraphs of lines of pieces. A link whose target is not allowed, an unclosed `**`
 * and any other character stay text.
 */
export function parseAnnouncementBody(body: string): AnnouncementParagraph[] {
	return normalizeAnnouncementBody(body)
		.split(/\n{2,}/)
		.filter((paragraph) => paragraph.length > 0)
		.map((paragraph) => paragraph.split("\n").map(parseLine));
}

/** The body's text without its Markdown: what a screen reader's summary or a preview line says. */
export function announcementPlainText(body: string): string {
	return parseAnnouncementBody(body)
		.map((paragraph) =>
			paragraph.map((line) => line.map((piece) => piece.text).join("")).join("\n"),
		)
		.join("\n\n");
}

/**
 * Why a body is refused, or null: HTML (a tag or an entity), or a link to anything else than an
 * `https` address or a page of this site.
 */
export function announcementBodyProblem(body: string): "markup" | "link" | null {
	if (hasHtml(body)) return "markup";
	for (const line of body.split("\n")) {
		for (let index = line.indexOf("["); index !== -1; index = line.indexOf("[", index + 1)) {
			const link = linkAt(line, index);
			if (link && !link.href) return "link";
		}
	}
	return null;
}

/**
 * Why a period is refused, or null: an impossible date, a last day before the first, or more
 * than {@link ANNOUNCEMENT_LIMITS.months} months from the first day.
 */
export function announcementPeriodProblem(
	startsOn: string,
	endsOn: string,
): "date" | "order" | "too_long" | null {
	let start: ReturnType<typeof parseLocalDate>;
	let end: ReturnType<typeof parseLocalDate>;
	try {
		start = parseLocalDate(startsOn);
		end = parseLocalDate(endsOn);
	} catch {
		return "date";
	}
	if (end.compare(start) < 0) return "order";
	return end.compare(start.add({ months: ANNOUNCEMENT_LIMITS.months })) > 0 ? "too_long" : null;
}

/** The last day an announcement starting on `startsOn` may run to. */
export const announcementLatestEnd = (startsOn: string): string =>
	parseLocalDate(startsOn).add({ months: ANNOUNCEMENT_LIMITS.months }).toString();

export type AnnouncementPeriod = { startsOn: string; endsOn: string };

/**
 * Where an announcement stands on a civil day: still to come, shown (both ends included), or
 * over.
 */
export type AnnouncementPhase = "scheduled" | "shown" | "ended";

export function announcementPhase(period: AnnouncementPeriod, today: string): AnnouncementPhase {
	if (period.endsOn < today) return "ended";
	return period.startsOn <= today ? "shown" : "scheduled";
}

/** Counts against {@link ANNOUNCEMENT_LIMITS.active}: shown or still to come. */
export const isActiveAnnouncement = (period: AnnouncementPeriod, today: string): boolean =>
	announcementPhase(period, today) !== "ended";

type Ordered = AnnouncementPeriod & { id: number; pinned: boolean };

/** Pinned ones first, then the most recent first day first, then the newest. */
export function orderAnnouncements<T extends Ordered>(announcements: readonly T[]): T[] {
	return [...announcements].sort(
		(a, b) =>
			Number(b.pinned) - Number(a.pinned) || b.startsOn.localeCompare(a.startsOn) || b.id - a.id,
	);
}

/**
 * Which dates are worth printing beside an announcement: both ends for a closure, whose days are
 * the news; the last day for a notice of at most {@link ANNOUNCEMENT_SHORT_DAYS} days (a heat
 * wave); none for a lasting one ("homeopathy by appointment only"), which its text says.
 */
export function announcementDates(
	announcement: AnnouncementPeriod & { kind: AnnouncementKind },
): "period" | "until" | null {
	if (announcement.kind === "closure") return "period";
	const days =
		parseLocalDate(announcement.endsOn).compare(parseLocalDate(announcement.startsOn)) + 1;
	return days <= ANNOUNCEMENT_SHORT_DAYS ? "until" : null;
}

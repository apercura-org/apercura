/**
 * The pages a territory pays for (docs/territories.md): what a territory may hold, the few formats
 * of its text, and the figures that are too small to print. Pure: the forms, the services, the
 * public page and the frame read the same rules.
 */

/** A territory's page: prepared, online, or taken down by an administrator. */
export const TERRITORY_STATUSES = ["draft", "published", "suspended"] as const;
export type TerritoryStatus = (typeof TERRITORY_STATUSES)[number];

/** What a territory wrote: being written, waiting for an administrator, then online or sent back. */
export const TERRITORY_DRAFT_STATUSES = ["draft", "submitted", "approved", "refused"] as const;
export type TerritoryDraftStatus = (typeof TERRITORY_DRAFT_STATUSES)[number];

export const TERRITORY_LIMITS = {
	name: 100,
	slug: 60,
	introduction: 4000,
	contactName: 120,
	contactEmail: 200,
	website: 200,
	reason: 500,
	/** Towns and departments of one territory: the largest intercommunal bodies have under 200. */
	places: 300,
} as const;

/** The address of a territory's page: lowercase letters, digits and single hyphens inside. */
export const isTerritorySlug = (slug: string): boolean =>
	slug.length >= 3 &&
	slug.length <= TERRITORY_LIMITS.slug &&
	/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);

export type TerritoryCode = { kind: "department" | "town"; code: string };

/**
 * The official codes of a territory, as a public body lists them: department numbers (`29`, `2A`,
 * `974`) and the INSEE codes of towns (`29019`, `2A004`, `97411`), separated by spaces, commas,
 * semicolons or new lines. The two never have the same length, so nothing else tells them apart,
 * and a town's department is never guessed from its code: the places themselves say it.
 */
export function parseTerritoryCodes(text: string): { codes: TerritoryCode[]; invalid: string[] } {
	const codes = new Map<string, TerritoryCode>();
	const invalid = new Set<string>();
	for (const token of text.toUpperCase().split(/[\s,;]+/)) {
		if (token === "") continue;
		if (/^(?:\d{2}|2[AB]|9[78]\d)$/.test(token))
			codes.set(token, { kind: "department", code: token });
		else if (/^(?:\d{5}|2[AB]\d{3})$/.test(token)) codes.set(token, { kind: "town", code: token });
		else invalid.add(token);
	}
	return { codes: [...codes.values()], invalid: [...invalid] };
}

/** Under this number, a count could point at someone: it is said to be small, not printed. */
export const SMALL_COUNT = 5;

/** A count as it may be printed: the number, or `few` for one to four. */
export type StatedCount = number | "few";

export const statedCount = (count: number): StatedCount =>
	count > 0 && count < SMALL_COUNT ? "few" : count;

/** One open replacement: its days, and the practice that looks for someone, never printed. */
export type OpenMission = { organizationId: string; startsOn: string; endsOn: string };

export type MissionSummary = {
	count: StatedCount;
	/** The days asked for, the first to start first, without the practice, the town or the profession. */
	dates: { startsOn: string; endsOn: string; missions: number }[];
};

/**
 * What people without an account may read of the open replacements of an area. A practice agrees to
 * show a mission to practitioners of its profession, not to its patients: the number is printed
 * once it is not a small one, and the days once they come from enough practices that none of them
 * can be told to be away.
 */
export function summarizeMissions(missions: readonly OpenMission[]): MissionSummary {
	const practices = new Set(missions.map((mission) => mission.organizationId));
	const dates = new Map<string, MissionSummary["dates"][number]>();
	if (practices.size >= SMALL_COUNT) {
		for (const { startsOn, endsOn } of missions) {
			const key = `${startsOn} ${endsOn}`;
			const same = dates.get(key);
			dates.set(key, { startsOn, endsOn, missions: (same?.missions ?? 0) + 1 });
		}
	}
	return {
		count: statedCount(missions.length),
		dates: [...dates].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, range]) => range),
	};
}

export type TextSpan = { text: string; strong: boolean };
export type TextBlock =
	| { kind: "heading"; spans: TextSpan[] }
	| { kind: "paragraph"; lines: TextSpan[][] }
	| { kind: "list"; items: TextSpan[][] };

/** A line cut at its `**bold**` parts; a pair left open is printed as it was typed. */
function spansOf(line: string): TextSpan[] {
	const parts = line.split("**");
	if (parts.length % 2 === 0) {
		const last = parts.pop() ?? "";
		parts.push(`${parts.pop() ?? ""}**${last}`);
	}
	return parts
		.map((text, index) => ({ text, strong: index % 2 === 1 }))
		.filter((span) => span.text !== "");
}

/**
 * The text a territory writes, as blocks: `## ` starts a heading, `- ` an item of a list, `**bold**`
 * is bold, and an empty line ends a paragraph. Everything else is printed as typed: no link, no
 * image and no HTML can come out of it.
 */
export function territoryTextBlocks(text: string): TextBlock[] {
	const blocks: TextBlock[] = [];
	let open: TextBlock | null = null;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line === "") {
			open = null;
			continue;
		}
		const heading = /^#{1,3} +(\S.*)$/.exec(line)?.[1];
		const item = /^[-*•] +(\S.*)$/.exec(line)?.[1];
		if (heading) {
			blocks.push({ kind: "heading", spans: spansOf(heading) });
			open = null;
		} else if (item) {
			if (open?.kind !== "list") {
				open = { kind: "list", items: [] };
				blocks.push(open);
			}
			open.items.push(spansOf(item));
		} else {
			if (open?.kind !== "paragraph") {
				open = { kind: "paragraph", lines: [] };
				blocks.push(open);
			}
			open.lines.push(spansOf(line));
		}
	}
	return blocks;
}

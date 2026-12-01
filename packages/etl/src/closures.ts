/**
 * Closures known before the sources say so (#287). Germany's directory of hospitals describes
 * the 31st of December of its reporting year and is published some eighteen months later;
 * Switzerland's hospital figures are those of 2023. A hospital that closed since is still in
 * them, and its page would go on giving its phone and its emergency care as if it were open.
 *
 * A market's closures are a list checked into the repository (`sources/de/closures.ts`,
 * `sources/ch/closures.ts`), versioned with the code and reviewed like it: each entry names the
 * facility by its list's key (the end of its page's URL), the name the list gives it, the day it
 * closed and the public source that says so. The import applies the list before staging, the way
 * it applies suppressions: a closed facility's rows are dropped, so nothing of it is merged
 * again, and its page is removed in the same run (`removeAtOnce`), whatever the market's count of
 * absences. A removed page answers 404, like every removed page.
 *
 * An entry applies from its closing day on, so a closure announced for a date to come can be
 * listed early. It applies only while its key holds the name it records: a list that
 * renumbers its facilities never closes the wrong one, and the run reports the entry instead.
 * Entries whose facility is no longer in the source (a later edition dropped it) are reported as
 * absent, and can be deleted from the list.
 */
import { createHash } from "node:crypto";
import type { TransactionSql } from "./lib/db";

export type Closure = {
	/** The facility's identifier scheme (`DE-KHV`, `CH-BAG`). */
	idScheme: string;
	/** Its key in its list: the end of its page's URL (`…-k1a884746fe` is `1a884746fe`). */
	nationalId: string;
	/** The name its list gives it, as its page printed it: checked before the entry applies. */
	name: string;
	/** Its town, for the reader of the list. */
	town: string;
	/**
	 * The day the closure took effect (`YYYY-MM-DD`), as its source gives it; the last day of the
	 * month when the source names only the month ("Ende September 2025": `2025-09-30`).
	 */
	closedOn: string;
	/** The public statement of the closure: the operator's, an authority's, or a reputable report. */
	source: string;
	/** Another source that states it, where the first is a report rather than the operator's own. */
	corroboration?: string;
	/** What closed and what stays (an outpatient centre on the site, a merger elsewhere). */
	note?: string;
};

/** A row of a source as the closures see it. */
type Keyed = { nationalId: string; name: string };

export type ClosureReport = {
	/** The list's version: a digest of the entries in force on the run's day. */
	digest: string;
	/** Entries in force. */
	inForce: number;
	/** Rows dropped as closed, by key. */
	applied: { idScheme: string; nationalId: string; name: string; closedOn: string }[];
	/** Entries in force whose key holds another name: not applied. */
	renamed: { idScheme: string; nationalId: string; expected: string; found: string }[];
	/** Entries in force whose key no source read in the run holds. */
	absent: { idScheme: string; nationalId: string; name: string }[];
	/** Entries whose closing day is still to come. */
	pending: { idScheme: string; nationalId: string; name: string; closedOn: string }[];
};

/** A name compared without case, accents, punctuation or spacing. */
const nameKey = (name: string) =>
	name
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "");

/** True when an entry is in force on `today` (`YYYY-MM-DD`): its closing day has come. */
export const inForce = (closure: Closure, today: string) => closure.closedOn <= today;

/** A digest of the entries in force, the list's version in `stats.closures.digest`. */
export function closuresDigest(closures: readonly Closure[], today: string): string {
	const keys = closures
		.filter((closure) => inForce(closure, today))
		.map((closure) => `${closure.idScheme}|${closure.nationalId}|${nameKey(closure.name)}`)
		.sort();
	return createHash("sha256").update(keys.join("\n")).digest("hex").slice(0, 16);
}

/** Checks a market's list: every field present, dates real, sources links, no key twice. */
export function closureListProblems(closures: readonly Closure[]): string[] {
	const problems: string[] = [];
	const seen = new Set<string>();
	for (const closure of closures) {
		const key = `${closure.idScheme}|${closure.nationalId}`;
		if (seen.has(key)) problems.push(`${key}: listed twice`);
		seen.add(key);
		if (!closure.name.trim() || !closure.town.trim()) problems.push(`${key}: no name or town`);
		const date = new Date(`${closure.closedOn}T12:00:00Z`);
		if (
			!/^\d{4}-\d{2}-\d{2}$/.test(closure.closedOn) ||
			Number.isNaN(date.getTime()) ||
			date.toISOString().slice(0, 10) !== closure.closedOn
		) {
			problems.push(`${key}: closedOn "${closure.closedOn}" is not a day`);
		}
		for (const url of [closure.source, closure.corroboration].filter(
			(value): value is string => value !== undefined,
		)) {
			if (!/^https:\/\/[^\s]+$/.test(url)) problems.push(`${key}: "${url}" is not an https link`);
		}
	}
	return problems;
}

/**
 * The closures of one run: `partition` (or `split`) drops the closed rows of each source as it is
 * read, and `report` sums them up once every source was read.
 */
export class Closures {
	private readonly applied: ClosureReport["applied"] = [];
	private readonly renamed: ClosureReport["renamed"] = [];
	private readonly seen = new Set<string>();
	private readonly read = new Set<string>();

	constructor(
		private readonly closures: readonly Closure[],
		private readonly today: string,
	) {}

	/** The rows of a source of scheme `idScheme` that are not closed. */
	partition<Row extends Keyed>(idScheme: string, rows: readonly Row[]): Row[] {
		return this.split(idScheme, rows).open;
	}

	/** The rows of a source of scheme `idScheme`, open and closed. */
	split<Row extends Keyed>(idScheme: string, rows: readonly Row[]): { open: Row[]; closed: Row[] } {
		this.read.add(idScheme);
		const byKey = new Map(
			this.closures
				.filter((closure) => closure.idScheme === idScheme && inForce(closure, this.today))
				.map((closure) => [closure.nationalId, closure]),
		);
		const open: Row[] = [];
		const closed: Row[] = [];
		for (const row of rows) {
			const closure = byKey.get(row.nationalId);
			if (!closure) {
				open.push(row);
				continue;
			}
			this.seen.add(`${idScheme}|${row.nationalId}`);
			if (nameKey(row.name) !== nameKey(closure.name)) {
				this.renamed.push({
					idScheme,
					nationalId: row.nationalId,
					expected: closure.name,
					found: row.name,
				});
				open.push(row);
				continue;
			}
			this.applied.push({
				idScheme,
				nationalId: row.nationalId,
				name: row.name,
				closedOn: closure.closedOn,
			});
			closed.push(row);
		}
		return { open, closed };
	}

	/** The keys dropped as closed, for `removeAtOnce`. */
	keys(): { idScheme: string; nationalId: string }[] {
		return this.applied.map(({ idScheme, nationalId }) => ({ idScheme, nationalId }));
	}

	report(): ClosureReport {
		const current = this.closures.filter((closure) => inForce(closure, this.today));
		return {
			digest: closuresDigest(this.closures, this.today),
			inForce: current.length,
			applied: [...this.applied],
			renamed: [...this.renamed],
			absent: current
				.filter(
					(closure) =>
						this.read.has(closure.idScheme) &&
						!this.seen.has(`${closure.idScheme}|${closure.nationalId}`),
				)
				.map(({ idScheme, nationalId, name }) => ({ idScheme, nationalId, name })),
			pending: this.closures
				.filter((closure) => !inForce(closure, this.today))
				.map(({ idScheme, nationalId, name, closedOn }) => ({
					idScheme,
					nationalId,
					name,
					closedOn,
				})),
		};
	}
}

/** Logs what the closures did in a run, and returns the report (`stats.closures`). */
export function logClosures(report: ClosureReport, log: (line: string) => void): ClosureReport {
	if (report.inForce === 0 && report.pending.length === 0) return report;
	log(
		`closures: ${report.applied.length} applied of ${report.inForce} in force (version ${report.digest})${report.pending.length > 0 ? `, ${report.pending.length} to come` : ""}`,
	);
	for (const entry of report.renamed) {
		log(
			`closures: ${entry.idScheme} ${entry.nationalId} is "${entry.found}", not "${entry.expected}": not applied, review the entry`,
		);
	}
	for (const entry of report.absent) {
		log(
			`closures: ${entry.idScheme} ${entry.nationalId} (${entry.name}) is no longer in its source: the entry can go`,
		);
	}
	return report;
}

/**
 * Removes the pages of facilities a run dropped on purpose at once, without waiting for the
 * market's count of absences: the closed ones, and an entry another list replaces (Zürich city's
 * homes, `zh-stadt-heime`). Unclaimed ones only; a claimed page is kept and counted for review, as
 * for an absence. Their rows were dropped before staging, so their activities are already gone.
 */
export async function removeAtOnce(
	tx: TransactionSql,
	country: string,
	keys: readonly { idScheme: string; nationalId: string }[],
): Promise<{ removed: number; claimedNeedingReview: number }> {
	if (keys.length === 0) return { removed: 0, claimedNeedingReview: 0 };
	const schemes = keys.map((key) => key.idScheme);
	const ids = keys.map((key) => key.nationalId);
	const removed = await tx`
		UPDATE directory.practitioners p SET status = 'removed', removed_at = now(), indexable = false,
			updated_at = now()
		FROM unnest(${schemes}::text[], ${ids}::text[]) AS k (id_scheme, national_id)
		WHERE p.country = ${country} AND p.id_scheme = k.id_scheme AND p.national_id = k.national_id
			AND p.status = 'active' AND p.claim_status = 'unclaimed'
	`;
	const [review] = await tx<{ count: number }[]>`
		SELECT count(*)::integer AS count
		FROM directory.practitioners p
		JOIN unnest(${schemes}::text[], ${ids}::text[]) AS k (id_scheme, national_id)
			ON p.id_scheme = k.id_scheme AND p.national_id = k.national_id
		WHERE p.country = ${country} AND p.status = 'active' AND p.claim_status <> 'unclaimed'
	`;
	return { removed: removed.count, claimedNeedingReview: review?.count ?? 0 };
}

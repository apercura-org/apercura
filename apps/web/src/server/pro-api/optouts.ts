import "server-only";
import { parseEstablishmentSegment } from "@apercura/core";
import { readContactLine } from "@apercura/core/api";
import { FR_FINESS_SCHEME } from "@apercura/core/taxonomy";
import type { Database } from "@apercura/db";
import { contactOptouts } from "@apercura/db/schema";
import { sql } from "drizzle-orm";
import { type PractitionerRef, parsePractitionerRef } from "~/lib/practitioner-ref";
import { recordAudit } from "../audit";
import { type BlindIndexKind, contactFingerprint } from "../crypto/platform";

/*
 * Who does not want to be approached by the sales person (French law: article L34-5 of the CPCE,
 * GDPR article 21(2)). An address or a number is kept as a keyed fingerprint only, enough to
 * recognise it in a list; a page is kept by its register's number. Nothing here sends anything:
 * an administrator checks a list before someone else uses it.
 */

const LIST = "contact-optouts";

const fingerprint = (value: string, kind: BlindIndexKind) => contactFingerprint(value, kind, LIST);

export class OptoutError extends Error {
	constructor(readonly code: "INVALID_EMAIL" | "INVALID_PHONE" | "INVALID_PAGE" | "EMPTY") {
		super(code);
		this.name = "OptoutError";
	}
}

export type OptoutInput = {
	email?: string | null;
	phone?: string | null;
	/** A page's address, an RPPS or a FINESS number. */
	page?: string | null;
};

/** The register's number a page's address, or a number typed alone, stands for. */
export function pageRefOf(value: string): PractitionerRef | null {
	const path = value
		.trim()
		.replace(/[?#].*$/, "")
		.replace(/\/+$/, "");
	// A French establishment: `/fr/etablissement/{nom}-{finess}`, or its FINESS number alone. Only
	// there: the last nine digits of another market's address are not a FINESS number.
	const establishment =
		!path.includes("/") || /\/fr(-[a-z]+)?\//.test(path)
			? parseEstablishmentSegment((path.split("/").at(-1) ?? "").toLowerCase())
			: null;
	return establishment
		? { country: "FR", idScheme: FR_FINESS_SCHEME, nationalId: establishment.finess }
		: parsePractitionerRef(path, "FR");
}

const keyOf = (ref: { country: string; idScheme: string; nationalId: string }) =>
	`${ref.country}|${ref.idScheme}|${ref.nationalId}`;

type Value = Pick<typeof contactOptouts.$inferInsert, "kind" | "valueHash"> &
	Partial<PractitionerRef>;

function contactValue(value: string, kind: BlindIndexKind): Value {
	try {
		return { kind, valueHash: fingerprint(value, kind) };
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		throw new OptoutError(kind === "email" ? "INVALID_EMAIL" : "INVALID_PHONE");
	}
}

/**
 * A page, whether or not the directory shows one under that number: saying that it does not would
 * tell a stranger who asked to be removed, and the objection holds if the page comes back.
 */
function pageValue(value: string): Value {
	const ref = pageRefOf(value);
	if (!ref) throw new OptoutError("INVALID_PAGE");
	return { kind: "page", country: ref.country, idScheme: ref.idScheme, nationalId: ref.nationalId };
}

/**
 * Records an objection: an address, a number, a page, or several of them at once. One already
 * recorded is left as it is, and the answer does not say so: the form must not tell a stranger
 * whether an address is on the list.
 */
export async function addOptout(
	db: Database,
	input: OptoutInput,
	by: { adminId: string; headers?: Headers } | null,
): Promise<void> {
	const values: Value[] = [];
	if (input.email) values.push(contactValue(input.email, "email"));
	if (input.phone) values.push(contactValue(input.phone, "phone"));
	if (input.page) values.push(pageValue(input.page));
	if (values.length === 0) throw new OptoutError("EMPTY");
	await db.transaction(async (tx) => {
		await tx
			.insert(contactOptouts)
			.values(
				values.map((value) => ({
					...value,
					source: by ? "admin" : "form",
					createdBy: by?.adminId ?? null,
				})),
			)
			.onConflictDoNothing();
		if (!by) return;
		await recordAudit(tx, {
			actor: by.adminId,
			action: "contact_optout.add",
			subjectType: "contact_optout",
			subjectId: "list",
			headers: by.headers,
			details: { added: values.length },
		});
	});
}

/** How many objections of each kind are recorded. */
export async function optoutCounts(db: Database) {
	const rows = await db
		.select({ kind: contactOptouts.kind, count: sql<number>`count(*)::integer` })
		.from(contactOptouts)
		.groupBy(contactOptouts.kind);
	const counts = { email: 0, phone: 0, page: 0 };
	for (const row of rows) counts[row.kind as keyof typeof counts] = row.count;
	return counts;
}

/**
 * Why a line must go: its address, its number or its page objected (`email`, `phone`, `page`), or
 * its page was removed or is hidden at the person's request (`removed`).
 */
export type OptoutReason = "email" | "phone" | "page" | "removed";

export type OptoutCheck = {
	/** Lines read, the empty ones left out. */
	checked: number;
	/** Lines to take out of the list, numbered from 1 as pasted. */
	remove: { line: number; reasons: OptoutReason[] }[];
	/** Lines where no address, number or page was found: nothing says they may be used. */
	unread: number[];
};

type PageRow = {
	country: string;
	idScheme: string;
	nationalId: string;
	objected: boolean;
	removed: boolean;
	phones: string[];
};

/** The pages of `refs` and every page that objected, with the numbers they publish. */
async function readPages(db: Database, refs: readonly PractitionerRef[]): Promise<PageRow[]> {
	const keys = JSON.stringify(refs);
	return db.$client<PageRow[]>`
		WITH asked AS (
			SELECT r ->> 'country' AS country, r ->> 'idScheme' AS id_scheme,
				r ->> 'nationalId' AS national_id
			FROM jsonb_array_elements(${keys}::text::jsonb) r
			UNION
			SELECT country, id_scheme, national_id FROM directory.contact_optouts WHERE kind = 'page'
		)
		SELECT k.country, k.id_scheme AS "idScheme", k.national_id AS "nationalId",
			EXISTS (
				SELECT 1 FROM directory.contact_optouts o
				WHERE o.country = k.country AND o.id_scheme = k.id_scheme
					AND o.national_id = k.national_id
			) AS objected,
			(p.withheld_at IS NOT NULL OR coalesce(p.status = 'suppressed', false) OR EXISTS (
				SELECT 1 FROM directory.suppressions gone
				WHERE gone.country = k.country AND gone.id_scheme = k.id_scheme
					AND gone.national_id = k.national_id
			)) AS removed,
			ARRAY(
				SELECT DISTINCT number FROM directory.activities a
				JOIN directory.sites s ON s.id = a.site_id
				CROSS JOIN LATERAL (VALUES
					-- A switchboard answers for many people: one objection does not silence the others.
					(CASE WHEN s.phone_kind IS DISTINCT FROM 'switchboard' THEN s.phone END),
					(a.ameli_phone)) n(number)
				WHERE a.practitioner_id = p.id AND a.removed_at IS NULL AND number IS NOT NULL
			) AS phones
		FROM asked k
		LEFT JOIN directory.practitioners p ON p.country = k.country
			AND p.id_scheme = k.id_scheme AND p.national_id = k.national_id
	`;
}

/** The fingerprint of a number a page publishes, or null for one that cannot be read. */
function phoneFingerprint(phone: string): string | null {
	try {
		return fingerprint(phone, "phone");
	} catch {
		return null;
	}
}

/**
 * Checks a pasted list before anyone uses it: which lines name a person or a practice that
 * objected. Read generously (`readContactLine`): a line goes as soon as one of its contacts
 * matches, its page's numbers included. Neither the list nor the answer is stored.
 */
export async function checkOptouts(
	db: Database,
	list: string,
	by: { adminId: string; headers?: Headers },
): Promise<OptoutCheck> {
	const lines = list.split(/\r\n|\r|\n/).flatMap((text, index) => {
		if (text.trim() === "") return [];
		const contact = readContactLine(text);
		const pages = [...contact.urls, ...contact.nationalIds].flatMap((value) => {
			const ref = pageRefOf(value);
			return ref ? [ref] : [];
		});
		return [
			{
				line: index + 1,
				email: contact.emails.map((email) => fingerprint(email, "email")),
				phone: contact.phones.map((phone) => fingerprint(phone, "phone")),
				pages,
			},
		];
	});
	const refs = new Map(lines.flatMap((line) => line.pages.map((ref) => [keyOf(ref), ref])));
	const pages = await readPages(db, [...refs.values()]);
	const pageByKey = new Map(
		pages.map((page) => [
			keyOf(page),
			{
				...page,
				prints: page.phones.map(phoneFingerprint).filter((print) => print !== null),
			},
		]),
	);
	const emails = await recorded(db, "email", new Set(lines.flatMap((line) => line.email)));
	const phones = await recorded(
		db,
		"phone",
		new Set([
			...lines.flatMap((line) => line.phone),
			...[...pageByKey.values()].flatMap((page) => page.prints),
		]),
	);
	// A page that objected takes its own numbers with it, wherever the list writes them.
	const pagePhones = new Set(
		[...pageByKey.values()].filter((page) => page.objected).flatMap((page) => page.prints),
	);

	const remove: OptoutCheck["remove"] = [];
	const unread: number[] = [];
	for (const line of lines) {
		const named = line.pages.flatMap((ref) => pageByKey.get(keyOf(ref)) ?? []);
		const reasons: OptoutReason[] = [];
		if (line.email.some((print) => emails.has(print))) reasons.push("email");
		if (
			line.phone.some((print) => phones.has(print)) ||
			named.some((page) => page.prints.some((print) => phones.has(print)))
		) {
			reasons.push("phone");
		}
		if (named.some((page) => page.objected) || line.phone.some((print) => pagePhones.has(print))) {
			reasons.push("page");
		}
		if (named.some((page) => page.removed)) reasons.push("removed");
		if (reasons.length > 0) remove.push({ line: line.line, reasons });
		else if (line.email.length + line.phone.length + line.pages.length === 0) {
			unread.push(line.line);
		}
	}
	await recordAudit(db, {
		actor: by.adminId,
		action: "contact_optout.check",
		subjectType: "contact_optout",
		subjectId: "list",
		headers: by.headers,
		details: { checked: lines.length, remove: remove.length, unread: unread.length },
	});
	return { checked: lines.length, remove, unread };
}

/** Those of `prints` on the list. */
async function recorded(db: Database, kind: BlindIndexKind, prints: ReadonlySet<string>) {
	if (prints.size === 0) return new Set<string>();
	const rows = await db.$client<{ hash: string }[]>`
		SELECT value_hash AS hash FROM directory.contact_optouts
		WHERE kind = ${kind} AND value_hash = ANY (${[...prints]}::text[])
	`;
	return new Set(rows.map((row) => row.hash));
}

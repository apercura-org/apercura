import "server-only";
import {
	holdsContact,
	MAX_LIVE_OPENINGS,
	namesPractitioner,
	OPENING_VALID_DAYS,
	type OpeningEvent,
	type OpeningKind,
	type OpeningStatus,
	openingAfter,
	openingExpiry,
	openingKinds,
	openingStatusAt,
	type StoredOpeningStatus,
} from "@apercura/core/openings";
import type { Database } from "@apercura/db";
import { locumOpenings } from "@apercura/db/schema";
import { and, eq, type SQL, sql } from "drizzle-orm";
import type { OpeningData } from "~/lib/openings-schema";
import { at } from "~/server/booking/sql-time";
import type { Executor, Transaction } from "~/server/db-executor";
import { todayIn } from "~/server/locum/clock";
import {
	missionSites,
	practiceMayOffer,
	requireReplacedPractitioner,
} from "~/server/locum/eligibility";
import { LocumError } from "~/server/locum/errors";
import { missionFormData, siteLabel } from "~/server/locum/missions";
import { siteStillOffered } from "~/server/locum/search";
import { OPENING_LIMITS } from "./config";
import { OpeningError } from "./errors";
import { tellPerson } from "./notices";

/*
 * A practice's openings. Every function takes the organization the membership middleware checked
 * and reaches only its rows. Who may publish is the replacements' own rule (`locum/eligibility`).
 * A change names the revision it was decided on and takes the opening's row lock.
 */

export type OpeningRow = typeof locumOpenings.$inferSelect;

/** Condition on alias `m` (openings): published, and confirmed less than 90 days ago. */
const onShow = (nowMs: number): SQL => sql`(
	m.status = 'published' and m.confirmed_at > ${at(nowMs)} - make_interval(days => ${OPENING_VALID_DAYS})
)`;

/**
 * Condition on aliases `m` (openings) and `p` (its practitioner), the names the replacements'
 * conditions use: on show, from a practice that may still offer it, at a place still on its page.
 */
export const offered = (nowMs: number): SQL =>
	sql`(${onShow(nowMs)} and ${practiceMayOffer} and ${siteStillOffered})`;

const dateMs = (date: Date | null) => (date === null ? null : date.getTime());

export const statusOf = (opening: OpeningRow, nowMs: number): OpeningStatus =>
	openingStatusAt(
		{
			status: opening.status as StoredOpeningStatus,
			confirmedAt: dateMs(opening.confirmedAt),
		},
		nowMs,
	);

interface Target {
	organizationId: string;
	openingId: string;
	revision: number;
	nowMs: number;
}

/** The organization's opening under its row lock, at the revision the caller saw. */
async function lockOpening(tx: Transaction, input: Target): Promise<OpeningRow> {
	const [opening] = await tx
		.select()
		.from(locumOpenings)
		.where(
			and(
				eq(locumOpenings.id, input.openingId),
				eq(locumOpenings.organizationId, input.organizationId),
			),
		)
		.for("update");
	if (!opening) throw new OpeningError("NOT_FOUND");
	if (opening.revision !== input.revision) throw new OpeningError("STALE_REVISION");
	return opening;
}

function next(opening: OpeningRow, event: OpeningEvent, nowMs: number): StoredOpeningStatus {
	const after = openingAfter(statusOf(opening, nowMs), event);
	if (!after) throw new OpeningError("TRANSITION_REFUSED");
	return after;
}

/**
 * Refuses a text that gives away a practitioner whom some of its readers are not told: everyone when
 * the name is left out, and those without an account for the kinds that name nobody in public.
 */
async function checkAnonymity(
	tx: Transaction,
	opening: Pick<
		OpeningRow,
		"practitionerId" | "kind" | "showName" | "isPublic" | "description" | "software"
	>,
) {
	const named = opening.showName && (opening.kind === "succession" || !opening.isPublic);
	if (named) return;
	const text = [opening.description, opening.software].filter(Boolean).join("\n");
	const [person] = await tx.execute<{ first_name: string; last_name: string }>(sql`
		select first_name, last_name from directory.practitioners where id = ${opening.practitionerId}
	`);
	if (!person) throw new OpeningError("NOT_FOUND");
	if (namesPractitioner(text, { firstName: person.first_name, lastName: person.last_name })) {
		throw new OpeningError("TEXT_NAMES_YOU");
	}
	if (holdsContact(text)) throw new OpeningError("TEXT_HAS_CONTACT");
}

/** Checks the form against the practice's own page and places: what the row will hold. */
async function checkedOpening(
	tx: Transaction,
	organizationId: string,
	data: OpeningData,
	nowMs: number,
) {
	const practitioner = await requireReplacedPractitioner(tx, organizationId);
	if (!openingKinds(practitioner.professionCode).includes(data.kind)) {
		throw new OpeningError("KIND_NOT_OFFERED");
	}
	await requireSite(tx, practitioner.id, data.siteId);
	const { available, showName, ...facts } = data;
	if (available) {
		// The earliest civil day anywhere in France: a start is a plan, not a deadline.
		const today = todayIn("America/Martinique", nowMs);
		const earliest = available.month ? `${today.slice(0, 7)}-01` : today;
		if (available.from < earliest) throw new OpeningError("PAST_START");
	}
	const values = {
		...facts,
		availableFrom: available?.from ?? null,
		availableMonth: available?.month ?? false,
		showName: data.kind !== "succession" || showName,
		practitionerId: practitioner.id,
		professionCode: practitioner.professionCode,
		listingSlug: practitioner.listingSlug,
	};
	await checkAnonymity(tx, values);
	return values;
}

async function requireSite(tx: Transaction, practitionerId: number, siteId: number | null) {
	const sites = await missionSites(tx, practitionerId);
	// The replacements' own refusal, with the same sentence.
	if (!sites.some((site) => site.id === siteId)) throw new LocumError("UNKNOWN_SITE");
}

/** A new draft: nobody outside the practice sees it. */
export async function createOpening(
	db: Database,
	input: { organizationId: string; data: OpeningData; nowMs: number },
) {
	return db.transaction(async (tx) => {
		const values = await checkedOpening(tx, input.organizationId, input.data, input.nowMs);
		const [created] = await tx
			.insert(locumOpenings)
			.values({ ...values, organizationId: input.organizationId })
			.returning({ id: locumOpenings.id, revision: locumOpenings.revision });
		if (!created) throw new Error("Opening not inserted");
		return created;
	});
}

/** Edits an opening that is not over. Its kind is settled once it was published. */
export async function updateOpening(db: Database, input: Target & { data: OpeningData }) {
	return db.transaction(async (tx) => {
		const opening = await lockOpening(tx, input);
		next(opening, "edit", input.nowMs);
		if (opening.status !== "draft" && opening.kind !== input.data.kind) {
			throw new OpeningError("KIND_LOCKED");
		}
		const values = await checkedOpening(tx, input.organizationId, input.data, input.nowMs);
		const revision = opening.revision + 1;
		await tx
			.update(locumOpenings)
			.set({ ...values, revision })
			.where(eq(locumOpenings.id, opening.id));
		return { id: opening.id, revision };
	});
}

/**
 * Puts a draft on show, or says that an opening still stands: either way it is shown for 90 days
 * from now. An expired one takes a place among the live ones again.
 */
export async function showOpening(db: Database, input: Target & { event: "publish" | "confirm" }) {
	return db.transaction(async (tx) => {
		// The practice's openings are counted one publication at a time.
		await tx.execute(sql`
			select 1 from directory.organization where id = ${input.organizationId} for no key update
		`);
		const opening = await lockOpening(tx, input);
		const before = statusOf(opening, input.nowMs);
		const status = next(opening, input.event, input.nowMs);
		const practitioner = await requireReplacedPractitioner(tx, input.organizationId);
		if (practitioner.id !== opening.practitionerId) throw new LocumError("PRACTICE_NOT_ELIGIBLE");
		await requireSite(tx, practitioner.id, opening.siteId);
		// Again: the page's name may have changed since the text was saved.
		await checkAnonymity(tx, opening);
		if (before !== "published") {
			const [live] = await tx.execute<{ count: number }>(sql`
				select count(*)::int as count from locum.openings m
				where m.organization_id = ${input.organizationId} and ${onShow(input.nowMs)}
			`);
			if ((live?.count ?? 0) >= MAX_LIVE_OPENINGS) throw new OpeningError("TOO_MANY_LIVE");
		}
		const revision = opening.revision + 1;
		const now = new Date(input.nowMs);
		await tx
			.update(locumOpenings)
			.set({
				status,
				revision,
				confirmedAt: now,
				remindedAt: null,
				// A confirmation in time keeps the place in the list sorted by date.
				...(before === "published" ? {} : { publishedAt: now }),
			})
			.where(eq(locumOpenings.id, opening.id));
		return { id: opening.id, revision };
	});
}

/** Closes the answers that wait on some openings, and tells the people who sent them. */
async function closeAnswers(tx: Transaction, opening: SQL, nowMs: number) {
	const closed = await tx.execute<{ opening_id: string; user_id: string }>(sql`
		update locum.opening_answers a set status = 'closed', decided_at = ${at(nowMs)}
		where a.status = 'pending' and a.opening_id in (${opening})
		returning a.opening_id, a.user_id
	`);
	const people = new Map<string, string[]>();
	for (const row of closed) {
		people.set(row.opening_id, [...(people.get(row.opening_id) ?? []), row.user_id]);
	}
	for (const [openingId, userIds] of people) {
		await tellPerson(tx, userIds, {
			kind: "opening_closed",
			openingId,
			dedupeKey: `opening:${openingId}:closed`,
		});
	}
}

/** Ends an opening: filled, or withdrawn. Its pending answers are closed. */
export async function endOpening(db: Database, input: Target & { event: "fill" | "withdraw" }) {
	return db.transaction(async (tx) => {
		const opening = await lockOpening(tx, input);
		const status = next(opening, input.event, input.nowMs);
		const revision = opening.revision + 1;
		await tx
			.update(locumOpenings)
			.set({ status, revision, endedAt: new Date(input.nowMs) })
			.where(eq(locumOpenings.id, opening.id));
		await closeAnswers(tx, sql`${opening.id}::uuid`, input.nowMs);
		return { id: opening.id, revision };
	});
}

/**
 * Withdraws all the openings of a practice that closes, or whose page went back to its rightful
 * owner: what the former account wrote under that name is never shown again.
 */
export async function withdrawOpenings(tx: Transaction, organizationId: string, nowMs: number) {
	const withdrawn = await tx.execute<{ id: string }>(sql`
		update locum.openings
		set status = 'withdrawn', ended_at = ${at(nowMs)}, revision = revision + 1, updated_at = now()
		where organization_id = ${organizationId} and status in ('draft', 'published')
		returning id
	`);
	if (withdrawn.length === 0) return;
	await closeAnswers(
		tx,
		sql.join(
			[...withdrawn].map(({ id }) => sql`${id}::uuid`),
			sql`, `,
		),
		nowMs,
	);
}

/** What the form needs before anything is typed: whom it is for, where, and which kinds. */
export async function openingFormData(db: Database, organizationId: string) {
	const form = await missionFormData(db, organizationId);
	return { ...form, kinds: openingKinds(form.practitioner.professionCode) };
}

/** The facts of an opening every screen prints: nothing that tells whose it is. */
export function openingFacts(opening: OpeningRow, nowMs: number) {
	return {
		id: opening.id,
		kind: opening.kind as OpeningKind,
		status: statusOf(opening, nowMs),
		professionCode: opening.professionCode,
		listingSlug: opening.listingSlug,
		available: opening.availableFrom
			? { from: opening.availableFrom, month: opening.availableMonth }
			: null,
		daysPerWeek: opening.daysPerWeek,
		description: opening.description,
		software: opening.software,
		secretariat: opening.secretariat,
		homeVisits: opening.homeVisits,
		monthlyFeeCents: opening.monthlyFeeCents,
		feePercent: opening.feePercent,
		publishedAt: opening.publishedAt,
	};
}

/** One of the practice's openings. NOT_FOUND when it is not theirs. */
export async function practiceOpening(
	db: Database,
	input: { organizationId: string; openingId: string; nowMs: number },
) {
	const [opening] = await db
		.select()
		.from(locumOpenings)
		.where(
			and(
				eq(locumOpenings.id, input.openingId),
				eq(locumOpenings.organizationId, input.organizationId),
			),
		);
	if (!opening) throw new OpeningError("NOT_FOUND");
	return {
		...openingFacts(opening, input.nowMs),
		revision: opening.revision,
		siteId: opening.siteId,
		site: await siteLabel(db, opening.siteId),
		isPublic: opening.isPublic,
		showName: opening.showName,
		/** When it stops being shown unless confirmed; null when it never was on show. */
		expiresAt: opening.confirmedAt ? new Date(openingExpiry(opening.confirmedAt.getTime())) : null,
	};
}

/** Where a list stopped: the last row's moment and id. */
export interface MomentCursor {
	at: string;
	id: string;
}

/** The practice's openings, latest first, with the answers waiting for a decision. */
export async function practiceOpenings(
	db: Executor,
	input: { organizationId: string; cursor: MomentCursor | null; nowMs: number },
) {
	const rows = await db.execute<{
		id: string;
		kind: OpeningKind;
		status: StoredOpeningStatus;
		listing_slug: string;
		town: string | null;
		confirmed_ms: number | null;
		is_public: boolean;
		pending: number;
		created_at: string;
	}>(sql`
		select m.id, m.kind, m.status, m.listing_slug, coalesce(pl.name, s.commune_label) as town,
			extract(epoch from m.confirmed_at)::float8 * 1000 as confirmed_ms, m.is_public,
			(select count(*)::int from locum.opening_answers a
				where a.opening_id = m.id and a.status = 'pending') as pending,
			m.created_at::text
		from locum.openings m
		left join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		where m.organization_id = ${input.organizationId}
			${input.cursor ? sql`and (m.created_at, m.id) < (${input.cursor.at}::timestamptz, ${input.cursor.id}::uuid)` : sql``}
		order by m.created_at desc, m.id desc
		limit ${OPENING_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, OPENING_LIMITS.pageSize);
	const last = page.at(-1);
	return {
		items: page.map((row) => ({
			id: row.id,
			kind: row.kind,
			status: openingStatusAt({ status: row.status, confirmedAt: row.confirmed_ms }, input.nowMs),
			listingSlug: row.listing_slug,
			town: row.town,
			expiresAt: row.confirmed_ms === null ? null : new Date(openingExpiry(row.confirmed_ms)),
			isPublic: row.is_public,
			pending: row.pending,
		})),
		nextCursor: rows.length > page.length && last ? { at: last.created_at, id: last.id } : null,
	};
}

import "server-only";
import {
	type AnswerRefusal,
	type AnswerStatus,
	answerContactsVisible,
	answerRefusal,
	type OpeningKind,
	type StoredOpeningStatus,
} from "@apercura/core/openings";
import type { Database } from "@apercura/db";
import { locumOpenings } from "@apercura/db/schema";
import { eq, sql } from "drizzle-orm";
import type { Executor } from "~/server/db-executor";
import { type PageStanding, pageStanding } from "~/server/locum/eligibility";
import { practiceContacts } from "~/server/locum/engagements";
import { LocumError } from "~/server/locum/errors";
import { siteLabel } from "~/server/locum/missions";
import { toKm } from "~/server/locum/search";
import { openAnswer } from "./answer-text";
import { OPENING_LIMITS } from "./config";
import { OpeningError } from "./errors";
import { type OpeningRow, offered, openingFacts } from "./openings";

/*
 * What another practitioner reads of the openings. Where the practice leaves its name out
 * (`show_name`), nothing that leads to it is selected: not the page, the place, its address or its
 * postcode, and distances are measured to the centre of the town, so that several searches never
 * narrow the place down.
 */

/**
 * The reader's standing: a verified, published page of one of the five professions. A student's
 * licence is not enough: it lets them replace, not settle in a practice.
 */
export async function requireReader(db: Executor, userId: string): Promise<PageStanding> {
	const standing = await pageStanding(db, userId);
	if (!standing) throw new LocumError("NOT_ELIGIBLE");
	return standing;
}

/** Aliases `m`, `s` (its site) and `pl` (the site's town). */
const openingPoint = sql`(case when m.show_name then coalesce(s.location, pl.centroid) else pl.centroid end)`;

/** Sorts after every real distance: an opening without a position is shown last, never hidden. */
const NO_DISTANCE = 2_147_483_647;

/** The last row of a page: its distance, the moment it was published, its id. */
interface OpeningCursor {
	meters: number;
	at: string;
	id: string;
}

export interface OpeningSearch {
	sort: "distance" | "date";
	/** Null: every profession. */
	professionCode: string | null;
	/** Null: every kind. */
	kind: OpeningKind | null;
	/** Town to measure from. */
	placeId: number | null;
	/** Null: any distance. */
	radiusKm: number | null;
	/** Available on that day at the latest. */
	availableBy: string | null;
	cursor: OpeningCursor | null;
}

/** The openings on show, the nearest or the latest published first. Nothing else orders them. */
export async function searchOpenings(
	db: Database,
	userId: string,
	input: OpeningSearch,
	nowMs: number,
) {
	const reader = await requireReader(db, userId);
	const meters = sql`coalesce(round(st_distance(${openingPoint}, base.point))::int, ${NO_DISTANCE}::int)`;
	const order =
		input.sort === "distance"
			? sql`${meters}, m.published_at desc, m.id desc`
			: sql`m.published_at desc, m.id desc`;
	const older = input.cursor
		? sql`(m.published_at, m.id) < (${input.cursor.at}::timestamptz, ${input.cursor.id}::uuid)`
		: sql``;
	const after = !input.cursor
		? sql``
		: input.sort === "date"
			? sql`and ${older}`
			: sql`and (${meters} > ${input.cursor.meters}::int
				or (${meters} = ${input.cursor.meters}::int and ${older}))`;
	const rows = await db.execute<{
		id: string;
		organization_id: string;
		kind: OpeningKind;
		profession_code: string;
		listing_slug: string;
		town: string | null;
		department_code: string | null;
		meters: number;
		available_from: string | null;
		available_month: boolean;
		days_per_week: string | null;
		published_at: string;
		published_ms: number;
		answer: AnswerStatus | null;
	}>(sql`
		select m.id, m.organization_id, m.kind, m.profession_code, m.listing_slug,
			coalesce(pl.name, s.commune_label) as town, pl.department_code, ${meters} as meters,
			m.available_from::text, m.available_month, m.days_per_week::text, m.published_at::text,
			extract(epoch from m.published_at)::float8 * 1000 as published_ms,
			(select a.status from locum.opening_answers a
				where a.opening_id = m.id and a.user_id = ${userId}) as answer
		from locum.openings m
		join directory.practitioners p on p.id = m.practitioner_id
		join directory.sites s on s.id = m.site_id
		left join directory.places pl on pl.id = s.place_id
		cross join (
			select (select centroid from directory.places where id = ${input.placeId}::int) as point
		) base
		where ${offered(nowMs)}
			${input.professionCode === null ? sql`` : sql`and m.profession_code = ${input.professionCode}`}
			${input.kind === null ? sql`` : sql`and m.kind = ${input.kind}`}
			${input.availableBy === null ? sql`` : sql`and (m.available_from is null or m.available_from <= ${input.availableBy}::date)`}
			${input.radiusKm === null || input.placeId === null ? sql`` : sql`and (${openingPoint} is null or base.point is null or st_dwithin(${openingPoint}, base.point, ${input.radiusKm * 1000}))`}
			${after}
		order by ${order}
		limit ${OPENING_LIMITS.pageSize + 1}
	`);
	const page = [...rows].slice(0, OPENING_LIMITS.pageSize);
	const last = page.at(-1);
	return {
		items: page.map((row) => ({
			id: row.id,
			kind: row.kind,
			listingSlug: row.listing_slug,
			town: row.town,
			departmentCode: row.department_code,
			distanceKm: row.meters === NO_DISTANCE ? null : toKm(row.meters),
			available: row.available_from
				? { from: row.available_from, month: row.available_month }
				: null,
			daysPerWeek: row.days_per_week === null ? null : Number(row.days_per_week),
			publishedAt: new Date(row.published_ms),
			refusal: refusalFor(reader, {
				kind: row.kind,
				professionCode: row.profession_code,
				organizationId: row.organization_id,
			}),
			answer: row.answer,
		})),
		nextCursor:
			rows.length > page.length && last
				? { meters: last.meters, at: last.published_at, id: last.id }
				: null,
	};
}

const refusalFor = (
	reader: PageStanding,
	opening: { kind: OpeningKind; professionCode: string; organizationId: string },
): AnswerRefusal | null => answerRefusal(reader, opening);

/** Whether an opening may be answered now. */
export async function isOffered(db: Executor, openingId: string, nowMs: number): Promise<boolean> {
	const [row] = await db.execute<{ ok: boolean }>(sql`
		select ${offered(nowMs)} as ok
		from locum.openings m join directory.practitioners p on p.id = m.practitioner_id
		where m.id = ${openingId}::uuid
	`);
	return row?.ok === true;
}

/** Who publishes it and where, as far as the practice lets it be read. */
async function openingOrigin(db: Executor, opening: OpeningRow) {
	if (!opening.showName) {
		const [town] = await db.execute<{ name: string | null; department_code: string | null }>(sql`
			select coalesce(pl.name, s.commune_label) as name, pl.department_code
			from directory.sites s left join directory.places pl on pl.id = s.place_id
			where s.id = ${opening.siteId}
		`);
		return {
			practitioner: null,
			site: null,
			town: town?.name ?? null,
			departmentCode: town?.department_code ?? null,
		};
	}
	const [practitioner] = await db.execute<{ name: string; slug: string }>(sql`
		select first_name || ' ' || last_name as name, slug from directory.practitioners
		where id = ${opening.practitionerId} and status = 'active' and withheld_at is null
	`);
	const site = await siteLabel(db, opening.siteId);
	return {
		practitioner: practitioner ? { name: practitioner.name, slug: practitioner.slug } : null,
		site,
		town: site?.town ?? null,
		departmentCode: null,
	};
}

/**
 * One opening as another practitioner reads it: on show, or one they answered, whatever became of
 * it. Anything else answers NOT_FOUND.
 */
export async function openingForReader(
	db: Database,
	userId: string,
	openingId: string,
	nowMs: number,
) {
	const [answer] = await db.execute<{
		id: string;
		status: AnswerStatus;
		message_enc: string | null;
	}>(sql`
		select id, status, message_enc from locum.opening_answers
		where opening_id = ${openingId}::uuid and user_id = ${userId}
	`);
	const reader = await pageStanding(db, userId);
	if (!reader && !answer) throw new LocumError("NOT_ELIGIBLE");
	const [opening] = await db.select().from(locumOpenings).where(eq(locumOpenings.id, openingId));
	const open = opening !== undefined && (await isOffered(db, opening.id, nowMs));
	if (!opening || (!open && !answer)) throw new OpeningError("NOT_FOUND");
	const facts = openingFacts(opening, nowMs);
	const contact =
		answer &&
		answerContactsVisible(
			answer,
			{
				status: opening.status as StoredOpeningStatus,
				confirmedAt: opening.confirmedAt?.getTime() ?? null,
				endedAt: opening.endedAt?.getTime() ?? null,
			},
			nowMs,
		)
			? await practiceContacts(db, opening.organizationId)
			: null;
	return {
		...facts,
		...(await openingOrigin(db, opening)),
		/** May be answered right now, whatever the status says. */
		open,
		refusal: reader
			? refusalFor(reader, {
					kind: facts.kind,
					professionCode: opening.professionCode,
					organizationId: opening.organizationId,
				})
			: null,
		answer: answer
			? {
					id: answer.id,
					status: answer.status,
					message: answer.message_enc === null ? null : openAnswer(answer.message_enc, answer.id),
					/** The practice's e-mail address, once it accepted the contact. */
					email: contact?.email ?? null,
				}
			: null,
	};
}

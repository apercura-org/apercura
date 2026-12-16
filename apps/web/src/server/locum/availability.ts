import "server-only";
import { addDays, type DayPart, daysOfPeriod, freePart, type LocumDay } from "@apercura/core/locum";
import type { IsoWeekday } from "@apercura/core/time";
import type { Database } from "@apercura/db";
import { locumAvailability } from "@apercura/db/schema";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { AVAILABILITY_DAYS_AHEAD } from "~/lib/locum-schema";
import type { Executor, Transaction } from "~/server/db-executor";
import { lockProfile, matchAgain } from "./applications";
import { todayIn } from "./clock";
import { LocumError } from "./errors";
import { requireLocum } from "./profile";

/*
 * The days a locum says they can work. Only they read and write them; a practice only ever sees
 * how many days of its own mission fit. A day nobody marked is unknown, never "busy".
 */

/** Days are read at the capital's clock: a locum's profile has no time zone of its own. */
const TIME_ZONE = "Europe/Paris";

/** First and last days that can be marked. */
export function availabilityWindow(nowMs: number) {
	const today = todayIn(TIME_ZONE, nowMs);
	return { today, until: addDays(today, AVAILABILITY_DAYS_AHEAD) };
}

/** Parts of each day already given to a replacement, in a range of dates. */
async function takenParts(db: Executor, profileId: string, from: string, to: string) {
	const rows = await db.execute<{ date: string; part: DayPart }>(sql`
		select date::text, part from locum.engagement_days
		where profile_id = ${profileId}::uuid and live and date between ${from}::date and ${to}::date
		order by date, part
	`);
	const taken = new Map<string, DayPart[]>();
	for (const { date, part } of rows) taken.set(date, [...(taken.get(date) ?? []), part]);
	return taken;
}

/** The days the person marked or gave between two dates: what the month view draws. */
export async function availabilityBetween(
	db: Database,
	input: { userId: string; from: string; to: string; nowMs: number },
) {
	const { profile } = await requireLocum(db, input.userId);
	const marked = await db
		.select({ date: locumAvailability.date, part: locumAvailability.part })
		.from(locumAvailability)
		.where(
			and(
				eq(locumAvailability.profileId, profile.id),
				gte(locumAvailability.date, input.from),
				lte(locumAvailability.date, input.to),
			),
		);
	const taken = await takenParts(db, profile.id, input.from, input.to);
	const available = new Map(marked.map((day) => [day.date, day.part as DayPart]));
	const dates = [...new Set([...available.keys(), ...taken.keys()])].sort();
	return {
		...availabilityWindow(input.nowMs),
		days: dates.map((date) => {
			const given = taken.get(date) ?? [];
			const part = available.get(date);
			return {
				date,
				/** What is still offered: a half-day taken since is no longer part of it. */
				part: part ? freePart(part, given) : null,
				taken: given,
			};
		}),
	};
}

/** Writes days already checked; returns how many were left out because they are taken. */
async function write(
	tx: Transaction,
	profileId: string,
	dates: readonly string[],
	part: DayPart | null,
) {
	const [first] = dates;
	const last = dates.at(-1);
	if (!first || !last) return { written: 0, taken: 0 };
	await lockProfile(tx, profileId);
	const free: LocumDay[] = [];
	if (part) {
		const taken = await takenParts(tx, profileId, first, last);
		for (const date of dates) {
			const left = freePart(part, taken.get(date) ?? []);
			if (left) free.push({ date, part: left });
		}
	}
	await tx
		.delete(locumAvailability)
		.where(
			and(
				eq(locumAvailability.profileId, profileId),
				inArray(locumAvailability.date, part ? free.map((day) => day.date) : [...dates]),
			),
		);
	if (free.length > 0) {
		await tx.insert(locumAvailability).values(free.map((day) => ({ profileId, ...day })));
	}
	await matchAgain(tx, profileId);
	return part
		? { written: free.length, taken: dates.length - free.length }
		: { written: dates.length, taken: 0 };
}

/** Marks one day, or takes the mark away (`part` null). */
export async function setAvailability(
	db: Database,
	input: { userId: string; date: string; part: DayPart | null; nowMs: number },
) {
	const { profile } = await requireLocum(db, input.userId);
	const { today, until } = availabilityWindow(input.nowMs);
	if (input.date < today) throw new LocumError("PAST_DAYS");
	if (input.date > until) throw new LocumError("INVALID_DAYS");
	return db.transaction((tx) => write(tx, profile.id, [input.date], input.part));
}

/** Marks the chosen weekdays of a period, or takes their marks away. Past days are left alone. */
export async function fillAvailability(
	db: Database,
	input: {
		userId: string;
		from: string;
		to: string;
		weekdays: readonly IsoWeekday[];
		part: DayPart | null;
		nowMs: number;
	},
) {
	const { profile } = await requireLocum(db, input.userId);
	const { today, until } = availabilityWindow(input.nowMs);
	if (input.to < today) throw new LocumError("PAST_DAYS");
	if (input.from > input.to || input.to > until) throw new LocumError("INVALID_DAYS");
	let { from } = input;
	if (from < today) from = today;
	const days = daysOfPeriod(
		{
			from,
			to: input.to,
			weekdays: input.weekdays,
			part: "full",
		},
		AVAILABILITY_DAYS_AHEAD + 1,
	);
	return db.transaction((tx) =>
		write(
			tx,
			profile.id,
			days.map((day) => day.date),
			input.part,
		),
	);
}

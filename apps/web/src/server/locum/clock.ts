import { instantToLocalDate, type LocalDate } from "@apercura/core/time";
import { type SQL, sql } from "drizzle-orm";
import { at } from "~/server/booking/sql-time";

/** The civil day it is at a practice: what "past", "expired" and "completed" are measured from. */
export function todayIn(timeZone: string, nowMs: number): LocalDate {
	return instantToLocalDate(nowMs, timeZone).toString();
}

/** The same day in SQL, from a row's `time_zone` column. */
export function todaySql(timeZone: SQL, nowMs: number): SQL {
	return sql`(${at(nowMs)} at time zone ${timeZone})::date`;
}

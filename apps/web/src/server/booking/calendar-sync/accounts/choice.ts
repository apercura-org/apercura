/**
 * Which calendars of a Google or Microsoft account are read, and the one written to: always a
 * calendar this application created there, never one of the person's own.
 */
import { calendarLinks, calendarWrites } from "@apercura/db/schema";
import { and, eq } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { messagesFor } from "~/i18n/catalogs";
import { sealCalendarSecret } from "~/server/phi";
import { BookingError } from "../../errors";
import { practitionerTransaction } from "../../locks";
import type { BookingRuntime } from "../../runtime";
import { SYNC_LIMITS } from "../config";
import { type CalendarLink, openSecret } from "../link-secret";
import type { CalendarOption } from "../links";
import { ownerLocale } from "../owner-locale";
import { readDeadline } from "../provider";
import { enqueueUpcoming } from "../writes";
import { type AccountApi, accountApi } from "./api";
import type { AccountSecret } from "./calendar";
import type { AccountProvider } from "./config";
import { isAccount, linkTokens } from "./link-tokens";
import { stateKey } from "./state";

/** What a browser calls the calendar this application writes to, which may not exist yet. */
const SEPARATE = "separate";

/** The calendars of the account, without the ones this application writes to. */
export async function readableCalendars(
	rt: BookingRuntime,
	organizationId: string,
	provider: AccountProvider,
	api: AccountApi,
) {
	const links = await rt.db
		.select()
		.from(calendarLinks)
		.where(
			and(eq(calendarLinks.organizationId, organizationId), eq(calendarLinks.provider, provider)),
		);
	const ours = new Set<string | null>();
	for (const link of links) {
		const secret = await openSecret(rt.db, link);
		if (isAccount(secret)) ours.add(secret.write);
	}
	return (await api.calendars(readDeadline())).filter(({ id }) => !ours.has(id));
}

async function separateName(rt: BookingRuntime, organizationId: string): Promise<string> {
	const locale = await ownerLocale(rt.db, organizationId);
	const t = createTranslator({
		locale,
		messages: messagesFor(locale),
		namespace: "Agenda.settings.syncAccount",
	});
	return t("separateCalendar");
}

/** The calendar to write to: the one already made if it is still there, or a new one. */
export async function separateCalendar(
	rt: BookingRuntime,
	organizationId: string,
	api: AccountApi,
	known: string | null,
): Promise<string> {
	if (known !== null && (await api.calendarExists(known))) return known;
	return api.createCalendar(await separateName(rt, organizationId));
}

const apiOf = (rt: BookingRuntime, link: CalendarLink, secret: AccountSecret) =>
	accountApi(secret.provider, linkTokens(rt.db, link, secret, rt.nowMs()));

export async function calendarsOfAccount(
	rt: BookingRuntime,
	link: CalendarLink,
	secret: AccountSecret,
): Promise<CalendarOption[]> {
	const calendars = await readableCalendars(
		rt,
		link.organizationId,
		secret.provider,
		apiOf(rt, link, secret),
	);
	const options = calendars.map(({ id, name }) => ({
		id: stateKey(id),
		name,
		readable: true,
		writable: false,
		read: secret.read.includes(id),
		written: false,
	}));
	if (!secret.canWrite) return options;
	const separate = {
		id: SEPARATE,
		name: await separateName(rt, link.organizationId),
		readable: false,
		writable: true,
		read: false,
		written: link.writeEnabled,
	};
	return [...options, separate];
}

export async function chooseAccountCalendars(
	rt: BookingRuntime,
	link: CalendarLink,
	secret: AccountSecret,
	choice: { read: readonly string[]; writeTo: string | null; withReason: boolean },
): Promise<void> {
	const writing = choice.writeTo !== null;
	if (
		(writing && (choice.writeTo !== SEPARATE || !secret.canWrite)) ||
		choice.read.length > SYNC_LIMITS.maxCollections
	) {
		throw new BookingError("INVALID_INPUT");
	}
	const api = apiOf(rt, link, secret);
	const byKey = new Map(
		(await readableCalendars(rt, link.organizationId, secret.provider, api)).map(({ id }) => [
			stateKey(id),
			id,
		]),
	);
	const read = choice.read.map((key) => {
		const id = byKey.get(key);
		if (id === undefined) throw new BookingError("INVALID_INPUT");
		return id;
	});
	const write = writing
		? await separateCalendar(rt, link.organizationId, api, secret.write)
		: secret.write;
	const now = new Date(rt.nowMs());
	await practitionerTransaction(rt.db, link.practitionerId, async (tx) => {
		const [row] = await tx
			.select()
			.from(calendarLinks)
			.where(eq(calendarLinks.id, link.id))
			.for("update");
		// The tokens may have been renewed by the requests above: only the choice changes.
		const stored = row ? await openSecret(tx, row) : null;
		if (!stored || !isAccount(stored)) throw new BookingError("NOT_FOUND");
		const next: AccountSecret = { ...stored, read, write };
		await tx
			.update(calendarLinks)
			.set({
				secretEnc: await sealCalendarSecret(tx, link.organizationId, link.id, JSON.stringify(next)),
				writeEnabled: writing,
				writeReason: writing && choice.withReason,
				// A reading of the former choice, still under way, is dropped.
				leaseToken: null,
				leaseUntil: null,
				nextSyncAt: now,
			})
			.where(eq(calendarLinks.id, link.id));
		if (writing) await enqueueUpcoming(tx, link.id, now);
		else await tx.delete(calendarWrites).where(eq(calendarWrites.linkId, link.id));
	});
}

import "server-only";
import {
	type ActionToolName,
	type CallState,
	canAdvance,
	instantOfTimeId,
	mayBook,
	type ToolOutcome,
	timeId,
	VOICE_LIMITS,
	type VoiceLanguage,
	type VoiceSentences,
	type VoiceTools,
} from "@apercura/core/voice";
import { sites } from "@apercura/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { addLocalDays, localDayLabel, localToday, slotParts, slotTime } from "~/lib/slot-format";
import { findCalendar, findType } from "~/server/booking/availability";
import { BookingError } from "~/server/booking/errors";
import { bookingSlots } from "~/server/booking/public";
import type { BookingRuntime } from "~/server/booking/runtime";
import { ToolFailure } from "~/server/mcp/result";
import { normalizePatientPhone } from "~/server/phi";
import { videoTypeIds } from "~/server/teleconsultation/types";
import {
	type CallScope,
	cancelByPhone,
	confirmByPhone,
	holdByPhone,
	releaseByPhone,
} from "./booking";
import { VOICE_SERVER_LIMITS } from "./config";
import { practiceFacts } from "./facts";
import { keepMessage } from "./messages";

/*
 * What the assistant can do, in real. The model's arguments are checked like a visitor's: they
 * are written by something that a caller talks to. Each refusal is a short sentence the model can
 * act on, and it never says more than the caller may know.
 */

export interface CallToolsContext {
	rt: BookingRuntime;
	scope: CallScope;
	slug: string;
	language: VoiceLanguage;
	sentences: VoiceSentences;
	/** The caller's number (E.164), when the line shows it. */
	caller: string | null;
	/** Whether the code that cancels an appointment is given with it. */
	mayCancel: boolean;
	/** The practice trying its assistant: everything is read, nothing is written. */
	simulated: boolean;
}

const startsAt = z.string().transform((value, context) => {
	const instant = instantOfTimeId(value);
	if (instant) return instant;
	context.addIssue({ code: "custom", message: "Copy starts_at from free_times." });
	return z.NEVER;
});
const isoDay = z.iso.date();
const named = (max: number) => z.string().trim().min(1).max(max);
const phone = z.string().trim().max(40).optional();

const inputs = {
	free_times: z.object({
		calendar_id: z.uuid(),
		type_id: z.uuid(),
		from: isoDay.optional(),
		new_patient: z.boolean(),
	}),
	hold_time: z.object({
		calendar_id: z.uuid(),
		type_id: z.uuid(),
		starts_at: startsAt,
		first_name: named(80),
		last_name: named(80),
		phone,
		new_patient: z.boolean(),
	}),
	cancel_appointment: z.object({
		date: isoDay,
		time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
		// A transcript gives "48 21 59" or "4, 8, 2…".
		code: z
			.string()
			.max(40)
			.transform((value) => value.replace(/\D/g, ""))
			.pipe(z.string().length(6)),
	}),
	take_message: z.object({
		name: named(120),
		phone,
		message: named(VOICE_LIMITS.messageCharacters),
	}),
	request_home_visit: z.object({
		name: named(120),
		phone,
		address: named(200),
		message: named(VOICE_LIMITS.messageCharacters),
	}),
};

/** A refusal the model reads: a stable code and what to do about it. */
class Refused extends Error {
	constructor(
		readonly code: string,
		message: string,
	) {
		super(message);
		this.name = "Refused";
	}
}

const refused = (
	code: string,
	message: string,
	extra: Record<string, unknown> = {},
): ToolOutcome => ({ content: { error: code, message, ...extra }, isError: true });

/** What a booking service's refusal means for the caller; null: not theirs, a failure of ours. */
function bookingRefusal(error: BookingError): ToolOutcome | null {
	switch (error.code) {
		case "NOT_FOUND":
			return refused("NOT_FOUND", "No such calendar or kind of appointment is open for booking.");
		case "INVALID_SLOT":
		case "INVALID_INPUT":
			return refused("NOT_POSSIBLE", "This time cannot be booked. Ask free_times again.");
		case "RATE_LIMITED":
			return refused("TOO_MANY", "This cannot be done again now. Offer the practice instead.");
		case "TRANSITION_REFUSED":
			return refused("NOT_POSSIBLE", "This time can no longer be booked. Offer another one.");
		default:
			return null;
	}
}

function parse<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
	const result = schema.safeParse(input);
	if (result.success) return result.data;
	// The fields only: an argument can be a name or a number.
	const fields = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
	throw new Refused("INVALID_INPUT", `Check: ${fields.filter(Boolean).join(", ") || "the input"}.`);
}

/**
 * Times to offer: both halves of each day, or the whole of the first day when one was asked for.
 */
function offered(
	slots: readonly { day: string; time: string; instant: Date }[],
	wholeFirstDay: boolean,
) {
	const days = [...new Set(slots.map((slot) => slot.day))];
	return days.flatMap((day, index) => {
		const times = slots.filter((slot) => slot.day === day);
		if (wholeFirstDay && index === 0) return times;
		const morning = times.filter((slot) => slot.time < "12:00");
		const afternoon = times.filter((slot) => slot.time >= "12:00");
		return [...morning.slice(0, 2), ...afternoon.slice(0, 2)];
	});
}

/** The place as it is read back: its name and its town. */
async function placeOf(rt: BookingRuntime, siteId: number): Promise<string> {
	const [site] = await rt.db
		.select({ name: sites.name, town: sites.communeLabel })
		.from(sites)
		.where(eq(sites.id, siteId))
		.limit(1);
	return [site?.name, site?.town].filter(Boolean).join(", ");
}

export function callTools(context: CallToolsContext): VoiceTools {
	const { rt, scope, language, sentences, simulated } = context;
	const { organizationId, practitionerId } = scope;

	/** The number given, or the one that calls. */
	const reachableAt = (given: string | undefined): string | null => {
		if (!given) return context.caller;
		const number = normalizePatientPhone(given);
		if (!number) {
			throw new Refused(
				"INVALID_PHONE",
				"This is not a phone number. Ask the caller to repeat it.",
			);
		}
		return number;
	};
	const numberNeeded = (given: string | undefined): string => {
		const number = reachableAt(given);
		// In the simulator nobody calls: the number is not asked for, and none is kept.
		if (!number && !simulated) {
			throw new Refused("PHONE_REQUIRED", "The line hides the caller's number. Ask for one.");
		}
		return number ?? "";
	};

	/** A kind of appointment that can be taken by phone: at the practice. */
	const phoneType = async (calendarId: string, typeId: string) => {
		const type = await findType(rt.db, calendarId, typeId);
		if (type.location === "home") {
			throw new Refused(
				"HOME_VISIT",
				"Home visits are requested with request_home_visit, if you have it.",
			);
		}
		if ((await videoTypeIds(rt.db, [type.id])).has(type.id)) {
			throw new Refused(
				"BY_VIDEO",
				"This kind is held by video and its link is sent by email: it is booked online, on the practice's page, never by phone. Say so, or offer to take a message if you can.",
			);
		}
		return type;
	};

	const freeTimes = async (input: unknown): Promise<ToolOutcome> => {
		const asked = parse(inputs.free_times, input);
		const calendar = await findCalendar(rt.db, asked.calendar_id, {
			organizationId,
			practitionerId,
			openOnly: true,
		});
		const type = await phoneType(calendar.id, asked.type_id);
		const today = localToday(calendar.timeZone, rt.nowMs());
		const from = asked.from && asked.from > today ? asked.from : today;
		const days = VOICE_SERVER_LIMITS.daysRead;
		const { slots } = await bookingSlots(rt, {
			calendarId: calendar.id,
			typeId: type.id,
			fromDate: from,
			days,
			patient: asked.new_patient ? "new" : "existing",
		});
		const free = slots.map((instant) => {
			const parts = slotParts(instant.getTime(), calendar.timeZone, language);
			return { day: parts.day, time: slotTime(parts), instant };
		});
		const given = offered(free, asked.from !== undefined).slice(0, VOICE_SERVER_LIMITS.timesGiven);
		return {
			content: {
				searched_until: addLocalDays(from, days - 1),
				times: given.map((slot) => ({
					starts_at: timeId(slot.instant),
					date: slot.day,
					day: localDayLabel(slot.day, language, "long"),
					time: slot.time,
				})),
				more_times: free.length > given.length,
			},
			...(given.length > 0 ? { event: { type: "slots_given" as const } } : {}),
		};
	};

	const holdTime = async (input: unknown, state: CallState): Promise<ToolOutcome> => {
		if (!canAdvance(state, "held")) {
			return refused("ASK_FREE_TIMES_FIRST", "Call free_times, and let the caller choose.");
		}
		const asked = parse(inputs.hold_time, input);
		const number = numberNeeded(asked.phone);
		const calendar = await findCalendar(rt.db, asked.calendar_id, {
			organizationId,
			practitionerId,
			openOnly: true,
		});
		const type = await phoneType(calendar.id, asked.type_id);
		let appointmentId = "simulation";
		let typeName = type.name;
		if (simulated) {
			const { slots } = await bookingSlots(rt, {
				calendarId: calendar.id,
				typeId: type.id,
				fromDate: slotParts(asked.starts_at.getTime(), calendar.timeZone, language).day,
				days: 1,
			});
			if (!slots.some((slot) => slot.getTime() === asked.starts_at.getTime())) {
				return refused("NOT_POSSIBLE", "This time is not free. Ask free_times again.");
			}
		} else {
			const held = await holdByPhone(rt, scope, {
				calendarId: calendar.id,
				typeId: type.id,
				startsAt: asked.starts_at,
				patient: {
					firstName: asked.first_name,
					lastName: asked.last_name,
					phone: number,
					isNew: asked.new_patient,
				},
				language,
			});
			if (held.status === "slot_taken") {
				return refused("JUST_TAKEN", "Someone else took this time. Offer another one.", {
					times: held.alternatives.map((instant) => {
						const parts = slotParts(instant.getTime(), calendar.timeZone, language);
						return { starts_at: timeId(instant), day: parts.dateNoYear, time: slotTime(parts) };
					}),
				});
			}
			appointmentId = held.appointmentId;
			typeName = held.typeName;
		}
		const instant = asked.starts_at.toISOString();
		return {
			content: { held: true },
			event: {
				type: "held",
				held: {
					appointmentId,
					calendarId: calendar.id,
					typeId: asked.type_id,
					startsAt: instant,
					turn: state.turns,
				},
			},
			say: sentences.readBack({
				type: typeName,
				place: await placeOf(rt, calendar.siteId),
				startsAt: instant,
				patient: `${asked.first_name} ${asked.last_name}`,
			}),
		};
	};

	const book = async (state: CallState): Promise<ToolOutcome> => {
		if (!mayBook(state)) {
			return refused("NOT_CONFIRMED", "Hold a time first, and wait for the caller's yes.");
		}
		const { held } = state;
		const booked = simulated
			? { startsAt: new Date(held.startsAt), pending: false, code: "000000" }
			: await confirmByPhone(rt, scope, held.appointmentId);
		if (!booked) {
			return {
				...refused(
					"NO_LONGER_HELD",
					"The time was held too long and is free again. Hold it again.",
				),
				event: { type: "released" },
			};
		}
		return {
			content: { booked: !booked.pending, waits_for_the_practice: booked.pending },
			event: { type: "booked", pending: booked.pending },
			say: sentences.booked({
				startsAt: booked.startsAt.toISOString(),
				pending: booked.pending,
				code: context.mayCancel ? booked.code : null,
			}),
		};
	};

	const cancel = async (input: unknown): Promise<ToolOutcome> => {
		const asked = parse(inputs.cancel_appointment, input);
		const result = simulated
			? ({ status: "not_found" } as const)
			: await cancelByPhone(rt, scope, asked);
		switch (result.status) {
			case "cancelled":
				return {
					content: { cancelled: true },
					event: { type: "cancelled" },
					say: sentences.cancelled(result.startsAt.toISOString()),
				};
			case "too_late":
				return refused("TOO_LATE", "Too close to the appointment: the practice has to be told.");
			case "not_found":
				return refused(
					"NOT_FOUND",
					"No appointment at this time with this code. Check both once, then offer the practice. Never say which of the two is wrong.",
				);
		}
	};

	const message = async (
		kind: "message" | "home_visit",
		input: unknown,
		state: CallState,
	): Promise<ToolOutcome> => {
		const asked =
			kind === "home_visit"
				? parse(inputs.request_home_visit, input)
				: { ...parse(inputs.take_message, input), address: null };
		const taken = state.actions.filter((action) => action === "message" || action === "home_visit");
		if (taken.length >= VOICE_SERVER_LIMITS.messagesPerCall) {
			return refused("TOO_MANY", "Enough messages were taken in this call.");
		}
		// A message may do without a number ("I will be late"); nobody visits without calling first.
		const number = kind === "home_visit" ? numberNeeded(asked.phone) : reachableAt(asked.phone);
		if (!simulated) {
			await keepMessage(rt.db, {
				organizationId,
				callId: scope.callId,
				callTurn: state.turns,
				kind,
				name: asked.name,
				phone: number,
				text: asked.message,
				address: asked.address,
				nowMs: rt.nowMs(),
			});
		}
		return {
			content: { taken: true },
			event: { type: "message_taken", homeVisit: kind === "home_visit" },
			say: kind === "home_visit" ? sentences.homeVisitTaken : sentences.messageTaken,
		};
	};

	const run = async (
		name: ActionToolName,
		input: unknown,
		state: CallState,
	): Promise<ToolOutcome> => {
		switch (name) {
			case "practice_facts":
				return {
					content: await practiceFacts(rt, {
						organizationId,
						practitionerId,
						slug: context.slug,
						language,
					}),
				};
			case "free_times":
				return freeTimes(input);
			case "hold_time":
				return holdTime(input, state);
			case "release_time":
				if (!state.held) return refused("NOTHING_HELD", "No time is held.");
				if (!simulated) await releaseByPhone(rt, scope);
				return { content: { released: true }, event: { type: "released" } };
			case "book_appointment":
				return book(state);
			case "cancel_appointment":
				return cancel(input);
			case "take_message":
				return message("message", input, state);
			case "request_home_visit":
				return message("home_visit", input, state);
		}
	};

	return {
		async run(name, input, state) {
			try {
				return await run(name, input, state);
			} catch (error) {
				if (error instanceof Refused) return refused(error.code, error.message);
				if (error instanceof ToolFailure) {
					return refused("NOT_AVAILABLE", "The practice's facts cannot be read now.");
				}
				const refusal = error instanceof BookingError ? bookingRefusal(error) : null;
				if (refusal) return refusal;
				throw error;
			}
		},
	};
}

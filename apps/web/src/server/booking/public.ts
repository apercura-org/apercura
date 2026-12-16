import { appointmentTypes, calendars, sites } from "@apercura/db/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { replacedDaysOf, replacementsAt } from "~/server/locum/handover/public-name";
import { siteAddressLine } from "~/server/queries/site-address";
import { smsOffers } from "~/server/sms/consent";
import { videoTypeIds } from "~/server/teleconsultation/types";
import { findCalendar, findType, slotGrid } from "./availability";
import {
	BOOKING_LIMITS,
	bookingEnabled,
	inBookingMarket,
	runnable,
	waitlistEnabled,
} from "./config";
import { BookingError } from "./errors";
import { areaCommunes } from "./home-visit";
import { type BookingRuntime, limit } from "./runtime";

/*
 * Read-only public procedures. They never write booking data (lapsed holds are
 * filtered out at read time, never expired here): crawlers and link scanners
 * may call them as often as they like.
 */

/** `booking.options`: the open calendars of a practitioner (or one calendar) and their types. */
export async function bookingOptions(
	rt: BookingRuntime,
	input: {
		practitionerId?: number | undefined;
		calendarId?: string | undefined;
		/** Only the agendas it holds: a structure may run others of the same practitioner. */
		organizationId?: string | undefined;
	},
) {
	if (!bookingEnabled()) {
		throw new BookingError("BOOKING_DISABLED");
	}
	await limit(rt, rt.clientKey("booking-read"), BOOKING_LIMITS.slotsPerIp);
	if (input.practitionerId === undefined && input.calendarId === undefined) {
		throw new BookingError("INVALID_INPUT");
	}
	const rows = await rt.db
		.select({
			id: calendars.id,
			organizationId: calendars.organizationId,
			practitionerId: calendars.practitionerId,
			siteId: calendars.siteId,
			timeZone: calendars.timeZone,
			requirePhone: calendars.requirePhone,
			askFirstVisit: calendars.askFirstVisit,
			acceptsNewPatients: calendars.acceptsNewPatients,
			manualValidation: calendars.manualValidation,
			publicInstructions: calendars.publicInstructions,
			waitlistEnabled: calendars.waitlistEnabled,
			siteName: sites.name,
			addressLine: siteAddressLine,
			postcode: sites.postcode,
			communeLabel: sites.communeLabel,
		})
		.from(calendars)
		.innerJoin(sites, eq(sites.id, calendars.siteId))
		.where(
			and(
				eq(calendars.status, "open"),
				inBookingMarket(),
				runnable(),
				input.calendarId ? eq(calendars.id, input.calendarId) : undefined,
				input.practitionerId !== undefined
					? eq(calendars.practitionerId, input.practitionerId)
					: undefined,
				input.organizationId ? eq(calendars.organizationId, input.organizationId) : undefined,
			),
		)
		.orderBy(asc(calendars.createdAt));
	if (rows.length === 0) {
		return { calendars: [] };
	}
	const types = await rt.db
		.select({
			id: appointmentTypes.id,
			calendarId: appointmentTypes.calendarId,
			name: appointmentTypes.name,
			durationMin: appointmentTypes.durationMin,
			audience: appointmentTypes.audience,
			location: appointmentTypes.location,
			serviceAreaCodes: appointmentTypes.serviceAreaCodes,
		})
		.from(appointmentTypes)
		.where(
			and(
				inArray(
					appointmentTypes.calendarId,
					rows.map((row) => row.id),
				),
				eq(appointmentTypes.active, true),
			),
		)
		.orderBy(asc(appointmentTypes.position));
	const practitionerIds = [...new Set(rows.map((row) => row.practitionerId))];
	const replaced = new Map(
		await Promise.all(
			practitionerIds.map(
				async (id) => [id, await replacedDaysOf(rt.db.$client, id, rt.nowMs())] as const,
			),
		),
	);
	// Home visits: the communes the practitioner visits, which the patient chooses from. A home
	// visit without any commune cannot be booked, so it is not offered.
	const communes = new Map(
		(
			await areaCommunes(rt.db, [
				...new Set(
					types.flatMap((type) => (type.location === "home" ? type.serviceAreaCodes : [])),
				),
			])
		).map((commune) => [commune.code, commune]),
	);
	const reminders = await smsOffers(
		rt.db,
		rows.map((row) => row.organizationId),
	);
	const byVideo = await videoTypeIds(
		rt.db,
		types.map((type) => type.id),
	);
	return {
		calendars: rows.map(({ waitlistEnabled: switchedOn, organizationId, ...row }) => ({
			...row,
			/** Hours before the appointment a reminder by text message leaves; null: not offered. */
			smsReminderHours: reminders.get(organizationId) ?? null,
			/** Patients may ask to be told when an earlier slot comes free. */
			waitlist: switchedOn && waitlistEnabled(),
			/** The days someone else receives the patients: said before they confirm. */
			replacements: replacementsAt(replaced.get(row.practitionerId) ?? [], row.siteId),
			types: types
				.filter((type) => type.calendarId === row.id)
				.map(({ calendarId: _calendar, serviceAreaCodes, ...type }) => ({
					...type,
					location: type.location === "home" ? ("home" as const) : ("site" as const),
					/** Held by video: the patient goes nowhere. */
					video: byVideo.has(type.id),
					serviceArea:
						type.location === "home"
							? serviceAreaCodes.flatMap((code) => {
									const commune = communes.get(code);
									return commune
										? [{ code: commune.code, name: commune.name, postcodes: commune.postcodes }]
										: [];
								})
							: [],
				}))
				.filter((type) => type.location === "site" || type.serviceArea.length > 0),
		})),
	};
}

/** `booking.slots`: UTC starts over at most 14 local days (the client groups them by day). */
export async function bookingSlots(
	rt: BookingRuntime,
	input: {
		calendarId: string;
		typeId: string;
		fromDate: string;
		days: number;
		patient?: "new" | "existing" | undefined;
	},
) {
	if (!bookingEnabled()) {
		throw new BookingError("BOOKING_DISABLED");
	}
	await limit(rt, rt.clientKey("booking-read"), BOOKING_LIMITS.slotsPerIp);
	const calendar = await findCalendar(rt.db, input.calendarId, { openOnly: true });
	const type = await findType(rt.db, calendar.id, input.typeId);
	const { free, taken } = await slotGrid(
		rt.db,
		calendar,
		type,
		{ fromDate: input.fromDate, days: input.days },
		rt.nowMs(),
		input.patient ? { patient: input.patient } : {},
	);
	return {
		timeZone: calendar.timeZone,
		slots: free.map((ms) => new Date(ms)),
		/** Grid starts that cannot be booked: start instants only, never who holds them. */
		taken: taken.map((ms) => new Date(ms)),
	};
}

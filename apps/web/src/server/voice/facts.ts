import "server-only";
import type { VoiceLanguage } from "@apercura/core/voice";
import { bookingOptions } from "~/server/booking/public";
import type { BookingRuntime } from "~/server/booking/runtime";
import { readablePractitionerPage } from "~/server/mcp/pages";
import { describePractitioner } from "~/server/mcp/tools/get-page";

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

type PlaceHours = Awaited<
	ReturnType<typeof describePractitioner>
>["places"][number]["openingHours"];

function hoursOf(hours: PlaceHours) {
	if (!hours) return null;
	return {
		// A day the owner left out is closed: said, since the model cannot know it.
		week: Object.fromEntries(
			WEEKDAYS.map((name, index) => [
				name,
				(hours.week[(index + 1) as keyof typeof hours.week] ?? [])
					.map((range) => `${range.start}-${range.end}`)
					.join(", ") || "closed",
			]),
		),
		by_appointment_only: hours.byAppointmentOnly,
		note: hours.note,
	};
}

/** As the guard compares it with what the model says: the amount beside its currency. */
const price = (amount: number, maxAmount: number | null) =>
	maxAmount === null ? `${amount} €` : `${amount} € - ${maxAmount} €`;

/**
 * What the assistant may say about a practice: the facts its public page prints, read by the
 * directory's own MCP tool, and the kinds of appointment its own open calendars offer, not those of
 * an agenda a structure runs for the practitioner: the assistant cannot book there. A page that the
 * directory does not show gives nothing here either (the MCP tool refuses it).
 */
export async function practiceFacts(
	rt: BookingRuntime,
	practice: {
		organizationId: string;
		practitionerId: number;
		slug: string;
		language: VoiceLanguage;
	},
) {
	const { language } = practice;
	const page = await readablePractitionerPage({
		kind: "practitioner",
		locale: language,
		slug: practice.slug,
	});
	const [facts, { calendars }] = await Promise.all([
		describePractitioner(page, language, language),
		bookingOptions(rt, {
			practitionerId: practice.practitionerId,
			organizationId: practice.organizationId,
		}),
	]);
	const { fees } = facts;
	return {
		name: facts.name,
		profession: facts.specialty ?? facts.profession,
		languages: facts.languages,
		accessibility: facts.accessibility,
		website: facts.website,
		places: facts.places.map((place) => ({
			name: place.name,
			address: place.address,
			phone: place.phone?.display ?? null,
			opening_hours: hoursOf(place.openingHours),
			new_patients: place.newPatients,
		})),
		absences: facts.absences,
		fees: fees && {
			sector: fees.sector,
			optam: fees.optam,
			carte_vitale: fees.carteVitale,
			prices: fees.items.map((item) => ({
				for: item.label,
				price: price(item.amount, item.maxAmount),
			})),
			note: fees.note,
			means_of_payment: fees.paymentMethods,
		},
		appointments: calendars.map((calendar) => ({
			calendar_id: calendar.id,
			place: calendar.siteName,
			address: [
				calendar.addressLine,
				[calendar.postcode, calendar.communeLabel].filter(Boolean).join(" "),
			]
				.filter(Boolean)
				.join(", "),
			takes_new_patients: calendar.acceptsNewPatients,
			practice_confirms_each_request: calendar.manualValidation,
			instructions: calendar.publicInstructions,
			replaced: calendar.replacements,
			kinds: calendar.types
				.filter((type) => type.location === "site" && !type.video)
				.map((type) => ({
					type_id: type.id,
					name: type.name,
					minutes: type.durationMin,
					for_patients: type.audience,
				})),
			home_visits: calendar.types.some((type) => type.location === "home"),
			// Their link leaves by email, which a caller does not give.
			held_by_video_booked_only_online: calendar.types
				.filter((type) => type.video)
				.map((type) => type.name),
		})),
	};
}

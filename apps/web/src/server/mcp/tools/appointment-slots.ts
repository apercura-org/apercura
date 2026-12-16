import "server-only";

import { z } from "zod";
import { bookingLinkQuery } from "~/components/booking/preselection";
import { type Locale, marketOf } from "~/i18n/locales";
import { getTaxonomyLabels } from "~/lib/labels";
import { ownerContentOf } from "~/lib/owner-content";
import { pageSites } from "~/lib/practitioner-page-facts";
import { absoluteUrl } from "~/lib/site-url";
import { addLocalDays, localToday, slotParts, slotTime } from "~/lib/slot-format";
import { bookingOptions, bookingSlots } from "~/server/booking/public";
import type { PractitionerPage } from "~/server/queries/practitioner";
import type { McpContext } from "../context";
import { LANGUAGES, MARKETS } from "../locale";
import { readablePractitionerPage } from "../pages";
import { ok, ToolFailure } from "../result";
import { pageRefOf } from "./get-page";

export const appointmentSlotsInput = z.object({
	url: z
		.string()
		.max(500)
		.optional()
		.describe("The practitioner's page on apercura.org, as search_care or get_page returns it."),
	market: z
		.enum(MARKETS)
		.optional()
		.describe("With slug, instead of url: the market of the page (ISO 3166-1 alpha-2)."),
	slug: z
		.string()
		.max(200)
		.optional()
		.describe("With market, instead of url: the last segment of the page's address."),
	appointment_type_id: z
		.uuid()
		.optional()
		.describe("Only this appointment type (an id from a previous answer). Default: every type."),
	from: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional()
		.describe("First day (YYYY-MM-DD, the practice's local date). Default: today."),
	days: z
		.number()
		.int()
		.min(1)
		.max(14)
		.optional()
		.describe("How many days from `from` (1 to 14). Default: 7."),
	patient: z
		.enum(["new", "existing"])
		.optional()
		.describe("Whether the patient has seen this practitioner before, when a type depends on it."),
	language: z.enum(LANGUAGES).optional().describe("Language of the answer (ISO 639-1)."),
});

export type AppointmentSlotsInput = z.infer<typeof appointmentSlotsInput>;

/** At most this many appointment types are read in one call (one slot query each). */
const TYPES_READ = 4;
/** At most this many free times are returned per type. */
const SLOTS_SHOWN = 40;

const HOW_TO_BOOK =
	"Each free time has a bookingUrl: it opens the practitioner's page on apercura.org with the booking panel on that time, if it is still free. The patient enters their own details there and confirms with a code sent by email; the assistant cannot book for them.";

/** The answer for a page without an open agenda: its phone (when the page shows one) and URL. */
async function notBookable(page: PractitionerPage, locale: Locale, url: string) {
	const labels = await getTaxonomyLabels(locale);
	const content = ownerContentOf(page.payload, () => "");
	const sites = pageSites(page.payload, {
		showPhone: content.showPhone,
		name: labels.personName(page.payload),
	});
	const phone = sites.find((site) => site.phone)?.phone ?? null;
	return ok({
		market: marketOf(locale),
		url,
		name: labels.personName(page.payload),
		online: false,
		message:
			"This practitioner does not take online bookings on Apercura. Call the practice, or see the page.",
		phone: phone ? { display: phone.display, e164: phone.e164 } : null,
	});
}

/** `list_appointment_slots`: the booking options and free times of a practitioner's agenda. */
export async function listAppointmentSlots(ctx: McpContext, input: AppointmentSlotsInput) {
	const ref = pageRefOf(input);
	if (ref.kind !== "practitioner") {
		throw new ToolFailure(
			"INVALID_INPUT",
			"Only practitioners' pages take online bookings. get_page gives this establishment's phone.",
		);
	}
	const page = await readablePractitionerPage(ref);
	const locale = ref.locale;
	const url = absoluteUrl({ pathname: "/praticien/[slug]", params: { slug: page.slug } }, locale);
	if (!page.booking.open) return notBookable(page, locale, url);

	const rt = ctx.booking();
	const { calendars } = await bookingOptions(rt, { practitionerId: page.practitionerId });
	if (calendars.length === 0) return notBookable(page, locale, url);

	const wanted = input.appointment_type_id;
	const pairs = calendars
		.flatMap((calendar) => calendar.types.map((type) => ({ calendar, type })))
		.filter(({ type }) => !wanted || type.id === wanted);
	if (wanted && pairs.length === 0) {
		throw new ToolFailure("NOT_FOUND", "This appointment type is not open for booking.");
	}
	const read = new Set(pairs.slice(0, TYPES_READ).map(({ type }) => type.id));
	const days = input.days ?? 7;

	const slotsOf = async (calendarId: string, typeId: string, timeZone: string) => {
		const today = localToday(timeZone, ctx.now());
		const fromDate = input.from && input.from > today ? input.from : today;
		const result = await bookingSlots(rt, {
			calendarId,
			typeId,
			fromDate,
			days,
			patient: input.patient,
		});
		const free = result.slots.slice(0, SLOTS_SHOWN).map((start) => {
			const parts = slotParts(start.getTime(), timeZone, locale);
			return {
				startsAt: start.toISOString(),
				localDate: parts.day,
				localTime: slotTime(parts),
				bookingUrl: `${url}${bookingLinkQuery({ calendarId, typeId, startsAt: start })}`,
			};
		});
		return {
			from: fromDate,
			to: addLocalDays(fromDate, days - 1),
			slots: free,
			moreSlots: Math.max(0, result.slots.length - free.length),
		};
	};

	const answer = await Promise.all(
		calendars.map(async (calendar) => ({
			calendarId: calendar.id,
			place: {
				name: calendar.siteName,
				address: [
					calendar.addressLine,
					[calendar.postcode, calendar.communeLabel].filter(Boolean).join(" "),
				]
					.filter(Boolean)
					.join(", "),
			},
			timeZone: calendar.timeZone,
			acceptsNewPatients: calendar.acceptsNewPatients,
			confirmedByPractitioner: calendar.manualValidation,
			phoneRequired: calendar.requirePhone,
			instructions: calendar.publicInstructions,
			bookingUrl: `${url}${bookingLinkQuery({ calendarId: calendar.id })}`,
			appointmentTypes: await Promise.all(
				calendar.types
					.filter((type) => !wanted || type.id === wanted)
					.map(async (type) => ({
						id: type.id,
						name: type.name,
						durationMinutes: type.durationMin,
						forPatients: type.audience,
						location: type.location,
						// The patient then goes nowhere: `place` is only where the practice is.
						byVideo: type.video,
						homeVisitArea:
							type.location === "home"
								? type.serviceArea.map((commune) => ({
										name: commune.name,
										postcodes: commune.postcodes,
									}))
								: null,
						bookingUrl: `${url}${bookingLinkQuery({ calendarId: calendar.id, typeId: type.id })}`,
						availability: read.has(type.id)
							? await slotsOf(calendar.id, type.id, calendar.timeZone)
							: null,
					})),
			),
		})),
	);

	return ok({
		market: marketOf(locale),
		url,
		online: true,
		calendars: answer,
		typesNotRead:
			pairs.length > TYPES_READ
				? "More appointment types than one call reads: call again with appointment_type_id for the others."
				: null,
		howToBook: HOW_TO_BOOK,
	});
}

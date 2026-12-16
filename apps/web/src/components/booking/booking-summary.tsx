"use client";

import { FieldList, FieldRow, Notice } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { slotParts, slotTime } from "~/lib/slot-format";
import {
	type BookingCalendar,
	type BookingType,
	replacementOn,
	siteAddress,
} from "./booking-types";

/** A home visit's commune among the type's service area. */
export type HomeCommune = BookingType["serviceArea"][number];

/**
 * Where the appointment takes place: the practice's address, by video, or "À domicile — Lyon" for
 * a home visit (the patient's street stays out, as in the emails).
 */
export function usePlaceLabel() {
	const tEmail = useTranslations("booking.email");
	const tVideo = useTranslations("Teleconsultation.place");
	return (calendar: BookingCalendar, type: BookingType, commune: HomeCommune | null) =>
		type.location === "home"
			? commune
				? tEmail("atHomeIn", { commune: commune.name })
				: tEmail("atHome")
			: type.video
				? tVideo("byVideo")
				: [calendar.siteName, siteAddress(calendar)].filter(Boolean).join(", ");
}

/** Who receives the patient that day, and that they are a student when they are one. */
export function ReplacementText({
	replacement: { name, student },
	practitionerName,
}: {
	replacement: NonNullable<ReturnType<typeof replacementOn>>;
	practitionerName: string;
}) {
	const t = useTranslations("booking.panel.summary");
	return (
		<>
			{t("replacement", { locum: name, practitioner: practitionerName })}
			{student ? ` ${t("replacementStudent", { name, profession: student })}` : null}
		</>
	);
}

/**
 * Practitioner, place, reason and time of the booking, printed as booklet field rows, and who
 * receives the patient instead when the practitioner is replaced that day.
 */
export function BookingSummary({
	calendar,
	type,
	practitionerName,
	slotMs,
	commune = null,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	practitionerName: string;
	slotMs: number;
	commune?: HomeCommune | null;
}) {
	const t = useTranslations("booking.panel.summary");
	const tP = useTranslations("Practitioner");
	const locale = useLocale();
	const placeLabel = usePlaceLabel();
	const parts = slotParts(slotMs, calendar.timeZone, locale);
	const place = placeLabel(calendar, type, commune);
	const replacement = replacementOn(calendar.replacements, parts.day);
	const rows = (
		<FieldList>
			<FieldRow label={t("with")} value={practitionerName} emptyLabel={tP("notProvided")} />
			<FieldRow label={t("reason")} value={type.name} emptyLabel={tP("notProvided")} />
			<FieldRow label={t("date")} value={parts.date} emptyLabel={tP("notProvided")} />
			<FieldRow
				label={t("time")}
				value={<span className="tabular">{slotTime(parts)}</span>}
				emptyLabel={tP("notProvided")}
			/>
			<FieldRow label={t("place")} value={place} emptyLabel={tP("notProvided")} />
		</FieldList>
	);
	if (!replacement) return rows;
	return (
		<div className="flex flex-col gap-4">
			<Notice tone="info" role="none">
				<ReplacementText replacement={replacement} practitionerName={practitionerName} />
			</Notice>
			{rows}
		</div>
	);
}

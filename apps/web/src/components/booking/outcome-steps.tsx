"use client";

import { Badge, Button, Notice } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { buildIcs } from "~/lib/ics";
import { slotParts, slotTime } from "~/lib/slot-format";
import type { BookingResult } from "./booking-state";
import { BookingSummary, type HomeCommune, usePlaceLabel } from "./booking-summary";
import type { BookingCalendar, BookingType } from "./booking-types";
import { StepActions } from "./step-actions";

/** The time was taken meanwhile: the nearest free times, or back to the agenda. */
export function TakenStep({
	timeZone,
	alternatives,
	onPick,
	onAgenda,
}: {
	timeZone: string;
	alternatives: Date[];
	onPick: (slotMs: number, notice: string) => void;
	onAgenda: () => void;
}) {
	const t = useTranslations("booking.panel.taken");
	const locale = useLocale();
	const label = (ms: number) => {
		const parts = slotParts(ms, timeZone, locale);
		return `${parts.dateNoYear}, ${slotTime(parts)}`;
	};
	return (
		<div className="flex flex-col gap-6">
			<Notice tone="info" role="alert">
				{alternatives.length > 0 ? t("body") : t("none")}
			</Notice>
			{alternatives.length > 0 ? (
				<ul className="flex flex-col gap-2">
					{alternatives.map((start) => {
						const ms = new Date(start).getTime();
						return (
							<li key={ms}>
								<Button
									intent="ink"
									size="lg"
									className="w-full justify-start py-2.5 leading-snug tabular sm:w-auto"
									onPress={() => onPick(ms, t("picked", { slot: label(ms) }))}
								>
									{t("choose", { slot: label(ms) })}
								</Button>
							</li>
						);
					})}
				</ul>
			) : null}
			<div>
				<Button intent="quiet" onPress={onAgenda}>
					{t("seeAgenda")}
				</Button>
			</div>
		</div>
	);
}

/** The booking is confirmed or waits for the practice: what happens next, and the calendar file. */
export function DoneStep({
	calendar,
	type,
	practitionerName,
	commune,
	email,
	result,
	onClose,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	practitionerName: string;
	commune: HomeCommune | null;
	email: string;
	result: BookingResult;
	onClose: () => void;
}) {
	const t = useTranslations("booking.panel.done");
	const tEmail = useTranslations("booking.email");
	const locale = useLocale();
	const placeLabel = usePlaceLabel();
	const startMs = result.startsAt.getTime();
	const pending = result.status === "pending";

	const download = () => {
		const ics = buildIcs({
			method: "PUBLISH",
			uid: `${result.appointmentId}@${window.location.hostname}`,
			sequence: 0,
			startsAt: result.startsAt,
			endsAt: new Date(startMs + type.durationMin * 60_000),
			stampedAt: new Date(),
			// Same minimal title as the emails: the practitioner, never the reason.
			summary: tEmail("summary", { practitioner: practitionerName }),
			location: placeLabel(calendar, type, commune),
		});
		const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
		const link = document.createElement("a");
		link.href = url;
		link.download = "rendez-vous.ics";
		document.body.append(link);
		link.click();
		link.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
	};

	const deadline = result.pendingUntil
		? (() => {
				const parts = slotParts(result.pendingUntil.getTime(), calendar.timeZone, locale);
				return `${parts.dateNoYear}, ${slotTime(parts)}`;
			})()
		: "";

	return (
		<div className="flex flex-col gap-6">
			<div role="status" className="flex flex-col items-start gap-3">
				<Badge tone={pending ? "ink" : "stamp"}>
					{pending ? t("pendingMark") : t("bookedMark")}
				</Badge>
				<p className="max-w-[60ch] text-body text-ink">
					{pending ? t("pendingBody", { deadline, email }) : t("confirmedBody", { email })}
				</p>
				{pending ? <p className="text-meta text-ink">{t("pendingNote")}</p> : null}
			</div>
			<BookingSummary
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				slotMs={startMs}
				commune={commune}
			/>
			{pending ? null : (
				<div className="flex flex-col items-start gap-2">
					<Button intent="ink" size="lg" onPress={download}>
						{t("calendar")}
					</Button>
					<p className="text-meta text-ink-muted">{t("calendarHint")}</p>
				</div>
			)}
			<StepActions
				onBack={null}
				primary={
					<Button intent="ink" size="lg" onPress={onClose}>
						{t("close")}
					</Button>
				}
			/>
		</div>
	);
}

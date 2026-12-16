"use client";

import { cn, ListBoxItem, Notice, Select } from "@apercura/ui";
import type { CalendarDate } from "@internationalized/date";
import { useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import { instantToLocalDate, localMinutes, minutesOf, noonOf } from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";

type Outputs = inferRouterOutputs<AppRouter>;
export type AgendaEntry = Outputs["agenda"]["list"][number];
export type AgendaCalendar = Outputs["agenda"]["calendars"][number];

export const sectionHeading = "type-title text-ink";

/** The printed name of a calendar's place. */
export function placeName(calendar: AgendaCalendar, fallback: string) {
	return calendar.siteName ?? calendar.addressLine ?? fallback;
}

/** "À domicile — Lyon" for a home visit (null at the site): the practice's own view. */
export function useHomeVisitLabel() {
	const t = useTranslations("Agenda.common");
	return (entry: AgendaEntry) => {
		if (entry.location !== "home") {
			return null;
		}
		const commune = entry.patient?.home?.communeName;
		return commune ? t("atHomeIn", { commune }) : t("atHome");
	};
}

/** "Alexis Martin", or the generic word when the details are gone (purged, still booking). */
export function usePatientName() {
	const t = useTranslations("Agenda.common");
	return (entry: AgendaEntry) =>
		entry.patient
			? [entry.patient.firstName, entry.patient.lastName].filter(Boolean).join(" ") || t("patient")
			: t("patient");
}

/** Statuses printed in the agenda; cancelled and declined entries free their time. */
export const SHOWN_IN_GRID = new Set(["held", "pending", "confirmed", "completed", "no_show"]);

export function useAgendaFormat(timeZone: string) {
	const format = useFormatter();
	return {
		time: (date: Date) =>
			format.dateTime(date, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
		day: (date: Date) =>
			format.dateTime(date, { timeZone, weekday: "long", day: "numeric", month: "long" }),
		dateTime: (date: Date) =>
			format.dateTime(date, {
				timeZone,
				weekday: "long",
				day: "numeric",
				month: "long",
				hour: "2-digit",
				minute: "2-digit",
				hourCycle: "h23",
			}),
		localDay: (date: CalendarDate, style: "long" | "short" = "long") =>
			format.dateTime(
				noonOf(date),
				style === "long"
					? { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }
					: { timeZone: "UTC", weekday: "short", day: "numeric" },
			),
	};
}

/** The discreet line under every page that shows decrypted patient details. */
export function AccessNote({ isOwner }: { isOwner: boolean }) {
	const t = useTranslations("Agenda.common");
	return (
		<p className="max-w-[65ch] text-meta text-ink-muted">
			{t("accessLogged")}
			{isOwner ? (
				<>
					{" "}
					<Link href={PRO_ROUTES.accessLog} className="link">
						{t("accessLogLink")}
					</Link>
				</>
			) : null}
		</p>
	);
}

/** Invalidates every agenda query after a change. */
export function useAgendaRefresh() {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: trpc.agenda.pathKey() });
}

/** The error code of a tRPC failure (`message` carries it), or null. */
export function errorCode(error: unknown): string | null {
	return error && typeof error === "object" && "message" in error
		? String((error as { message: unknown }).message)
		: null;
}

/** Today's date in a calendar's time zone, and the minute it is there now. */
export function localNow(nowMs: number, timeZone: string) {
	return { date: instantToLocalDate(nowMs, timeZone), minute: localMinutes(nowMs, timeZone) };
}

/** A calendar picker when the practice has several places. */
export function CalendarSelect({
	calendars,
	value,
	onChange,
}: {
	calendars: readonly AgendaCalendar[];
	value: string;
	onChange: (id: string) => void;
}) {
	const t = useTranslations("Agenda.common");
	if (calendars.length < 2) {
		return null;
	}
	return (
		<Select
			label={t("placeLabel")}
			selectedKey={value}
			onSelectionChange={(key) => key !== null && onChange(String(key))}
			className="max-w-sm"
		>
			{calendars.map((calendar) => {
				const name = placeName(calendar, t("placeLabel"));
				const label = calendar.placeName
					? t("placeOption", { place: name, city: calendar.placeName })
					: name;
				return (
					<ListBoxItem key={calendar.id} id={calendar.id} textValue={label}>
						{label}
					</ListBoxItem>
				);
			})}
		</Select>
	);
}

export { minutesOf };

/**
 * The outcome of a form, printed after its submit button in a polite live region whose space
 * is reserved, so the button never moves when the message appears.
 */
export function ActionStatus({
	result,
	className,
}: {
	result: { tone: "success" | "error"; text: string } | null;
	className?: string;
}) {
	return (
		<div
			aria-live="polite"
			aria-atomic="true"
			className={cn("min-h-[3.75rem] break-words", className)}
		>
			{result ? (
				<Notice tone={result.tone} role="none">
					{result.text}
				</Notice>
			) : null}
		</div>
	);
}

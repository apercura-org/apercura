"use client";

import {
	Button,
	buttonClass,
	EmptyState,
	FieldList,
	FieldRow,
	Notice,
	SkeletonText,
	WeekGrid,
	type WeekGridDay,
	type WeekGridEntry,
	type WeekGridTone,
} from "@apercura/ui";
import type { CalendarDate } from "@internationalized/date";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";
import { Link } from "~/i18n/navigation";
import {
	dayBounds,
	hhmm,
	instantToLocalDate,
	isoWeekday,
	localMinutes,
	minutesOf,
	parseIsoDate,
	weekStart,
} from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { AddEntryDialog } from "./add-entry-dialog";
import {
	CalendarSelect,
	type HostedOrganization,
	isOver,
	NO_STRUCTURE,
	UnreadAgendas,
	useAgendaCalendars,
} from "./agenda-calendars";
import {
	AccessNote,
	type AgendaCalendar,
	type AgendaEntry,
	SHOWN_IN_GRID,
	useAgendaFormat,
	usePatientName,
} from "./agenda-shared";
import { EntryDialog } from "./entry-dialog";
import { WeekToolbar } from "./week-toolbar";

const TONE: Record<string, WeekGridTone> = {
	held: "held",
	pending: "pending",
	confirmed: "booked",
	completed: "done",
	no_show: "absent",
};

function useNow() {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 60_000);
		return () => window.clearInterval(timer);
	}, []);
	return now;
}

/** Narrow screens open on the day view (a week of columns does not fit a phone). */
function useInitialView() {
	const [view, setView] = useState<"week" | "day">("week");
	useEffect(() => {
		if (window.matchMedia("(max-width: 767px)").matches) setView("day");
	}, []);
	return [view, setView] as const;
}

function openWindows(calendar: AgendaCalendar, date: CalendarDate) {
	const weekday = isoWeekday(date);
	const iso = date.toString();
	return calendar.rules
		.filter(
			(rule) =>
				rule.weekday === weekday &&
				(!rule.validFrom || rule.validFrom <= iso) &&
				(!rule.validUntil || rule.validUntil >= iso),
		)
		.map((rule) => [minutesOf(rule.startTime) ?? 0, minutesOf(rule.endTime) ?? 0] as const);
}

/**
 * The agenda's week (or day, on a phone): one calendar at a time, entries over the opening
 * hours, a free cell to add an appointment or a block, an entry to see and change it.
 */
export function WeekView({
	organizationId,
	isOwner,
	initialDay,
	initialCalendarId = null,
	hosted = NO_STRUCTURE,
	byProfessional = false,
}: {
	organizationId: string;
	isOwner: boolean;
	/** The day and the calendar a link to the agenda asks for, when it does. */
	initialDay?: string | undefined;
	initialCalendarId?: string | null | undefined;
	/** The structures that run an agenda for this practitioner: shown among their places. */
	hosted?: readonly HostedOrganization[];
	/** A structure's agendas, told apart by professional: they are all at the same place. */
	byProfessional?: boolean;
}) {
	const t = useTranslations("Agenda.week");
	const tCommon = useTranslations("Agenda.common");
	const tMessages = useTranslations("PatientMessages.agenda");
	const tAgendas = useTranslations("StructureAgendas.agenda");
	const trpc = useTRPC();
	const nowMs = useNow();
	const [view, setView] = useInitialView();
	const calendarsQuery = useAgendaCalendars([
		organizationId,
		...hosted.map((structure) => structure.organizationId),
	]);
	const { calendars } = calendarsQuery;
	const [calendarId, setCalendarId] = useState<string | null>(initialCalendarId);
	const calendar = calendars.find((item) => item.id === calendarId) ?? calendars[0] ?? null;
	const timeZone = calendar?.timeZone ?? "Europe/Paris";
	const [anchor, setAnchor] = useState<CalendarDate | null>(() => parseIsoDate(initialDay));
	const today = nowMs === null ? null : instantToLocalDate(nowMs, timeZone);
	const focusDate = anchor ?? today;

	const dates = useMemo(() => {
		if (!focusDate) return [];
		if (view === "day") return [focusDate];
		const monday = weekStart(focusDate);
		return Array.from({ length: 7 }, (_, index) => monday.add({ days: index }));
	}, [focusDate, view]);
	const first = dates[0];
	const last = dates.at(-1);
	const range =
		first && last && calendar
			? { from: dayBounds(first, timeZone)[0], to: dayBounds(last, timeZone)[1] }
			: null;

	const listQuery = useQuery({
		...trpc.agenda.list.queryOptions({
			organizationId: calendar?.organizationId ?? organizationId,
			calendarId: calendar?.id,
			from: new Date(range?.from ?? 0),
			to: new Date(range?.to ?? 1),
		}),
		enabled: range !== null && calendar !== null,
	});

	// One row per quarter hour when appointments are that short (one entry per row), else half hours.
	const step =
		calendar &&
		(calendar.stepMin < 30 || calendar.types.some((type) => type.active && type.durationMin < 30))
			? 15
			: 30;
	const format = useAgendaFormat(timeZone);
	const patientName = usePatientName();
	const [adding, setAdding] = useState<{ date: CalendarDate; minute: number } | null>(null);
	const [opened, setOpened] = useState<AgendaEntry | null>(null);

	const entries = useMemo(
		() =>
			(listQuery.data ?? []).filter(
				(entry) => SHOWN_IN_GRID.has(entry.status) || entry.kind === "block",
			),
		[listQuery.data],
	);

	const gridEntries = useMemo<WeekGridEntry[]>(() => {
		const out: WeekGridEntry[] = [];
		for (const entry of entries) {
			if (entry.kind === "block" && !(entry.status === "confirmed")) continue;
			dates.forEach((date, day) => {
				const [dayStart, dayEnd] = dayBounds(date, timeZone);
				const from = Math.max(entry.startsAt.getTime(), dayStart);
				const until = Math.min(entry.endsAt.getTime(), dayEnd);
				if (until <= from) return;
				const startMin = localMinutes(from, timeZone);
				const endMin = until >= dayEnd ? 24 * 60 : localMinutes(until, timeZone);
				const status = tCommon(`status.${entry.status}`);
				const isBlock = entry.kind === "block";
				const who = entry.status === "held" ? status : patientName(entry);
				const title = isBlock
					? `${format.time(entry.startsAt)} ${tCommon("block")}`
					: `${format.time(entry.startsAt)} ${entry.typeName ?? ""}`.trim();
				const marks = [
					...(entry.busyElsewhere ? [tCommon("busyElsewhereShort")] : []),
					...(entry.messages?.unread ? [tMessages("unread")] : []),
				];
				out.push({
					id: entry.id,
					day,
					startMin,
					endMin: Math.max(endMin, startMin + 5),
					tone: isBlock ? "block" : (TONE[entry.status] ?? "booked"),
					title,
					detail: isBlock
						? undefined
						: [who, ...(entry.status === "pending" ? [status] : []), ...marks].join(" · "),
					accessibleLabel: t("entry", {
						day: format.day(entry.startsAt),
						start: format.time(entry.startsAt),
						end: format.time(entry.endsAt),
						status: isBlock ? tCommon("block") : [status, ...marks].join(", "),
					}),
				});
			});
		}
		return out;
	}, [entries, dates, timeZone, format, patientName, t, tCommon, tMessages]);

	const gridDays = useMemo<WeekGridDay[]>(
		() =>
			calendar
				? dates.map((date) => ({
						key: date.toString(),
						label: format.localDay(date, "short"),
						accessibleLabel: format.localDay(date),
						isToday: today ? date.compare(today) === 0 : false,
						open: openWindows(calendar, date),
					}))
				: [],
		[calendar, dates, format, today],
	);

	const bounds = useMemo(() => {
		let start = 8 * 60;
		let end = 19 * 60;
		for (const day of gridDays) {
			for (const [from, until] of day.open) {
				start = Math.min(start, from);
				end = Math.max(end, until);
			}
		}
		for (const entry of gridEntries) {
			start = Math.min(start, entry.startMin);
			end = Math.max(end, entry.endMin);
		}
		return { start: Math.floor(start / 60) * 60, end: Math.min(24 * 60, Math.ceil(end / 60) * 60) };
	}, [gridDays, gridEntries]);

	const nowCell =
		nowMs !== null && today
			? (() => {
					const day = dates.findIndex((date) => date.compare(today) === 0);
					return day >= 0 ? { day, minute: localMinutes(nowMs, timeZone) } : null;
				})()
			: null;

	const page = (direction: -1 | 1) => {
		if (!focusDate) return;
		setAnchor(focusDate.add({ days: direction * (view === "day" ? 1 : 7) }));
	};

	if (calendarsQuery.isPending) {
		return <SkeletonText lines={4} label={t("loading")} />;
	}
	if (calendarsQuery.isError) {
		return (
			<Notice tone="error">
				{tCommon("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void calendarsQuery.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	const unreadAgendas = (
		<UnreadAgendas
			hosted={hosted}
			unread={calendarsQuery.unread}
			onRetry={() => void calendarsQuery.refetch()}
		/>
	);
	// Without a practice agenda, a structure's that could not be read is no reason to offer one.
	if (!calendar && calendarsQuery.unread.length > 0) {
		return unreadAgendas;
	}
	if (!calendar) {
		return (
			<EmptyState
				title={tCommon("noCalendar.title")}
				description={isOwner ? tCommon("noCalendar.bodyOwner") : tCommon("noCalendar.bodyStaff")}
				action={
					isOwner ? (
						<Link href={PRO_ROUTES.agendaSettings} className={buttonClass("ink")}>
							{tCommon("noCalendar.action")}
						</Link>
					) : undefined
				}
			/>
		);
	}

	const label =
		view === "day" && first
			? t("dayGridLabel", { date: format.localDay(first) })
			: t("gridLabel", { date: first ? format.localDay(first) : "" });

	return (
		<div className="flex flex-col gap-5">
			<WeekToolbar
				view={view}
				onViewChange={setView}
				label={label}
				onPage={page}
				onCurrent={() => setAnchor(null)}
				placeSelect={
					<CalendarSelect
						calendars={calendars}
						value={calendar.id}
						onChange={setCalendarId}
						byProfessional={byProfessional}
					/>
				}
			/>
			{unreadAgendas}
			{isOver(calendar, byProfessional) ? (
				<Notice tone="info" role="none">
					{tAgendas("over")}
				</Notice>
			) : null}
			<p className="hidden text-meta text-ink-muted md:block">{t("keyboardHint")}</p>
			{listQuery.isError ? (
				<Notice tone="error">
					{tCommon("loadFailed")}{" "}
					<Button intent="quiet" onPress={() => void listQuery.refetch()}>
						{tCommon("retry")}
					</Button>
				</Notice>
			) : null}
			<div aria-busy={listQuery.isFetching || undefined}>
				<WeekGrid
					days={gridDays}
					entries={gridEntries}
					startMin={bounds.start}
					endMin={bounds.end}
					stepMin={step}
					label={label}
					timeColumnLabel={t("timeColumn")}
					formatTime={hhmm}
					freeLabel={(day, minute, open) =>
						t(open ? "free" : "freeClosed", { day: day.accessibleLabel, time: hhmm(minute) })
					}
					onCellAction={(day, minute) => {
						const date = dates[day];
						if (date && !isOver(calendar, byProfessional)) setAdding({ date, minute });
					}}
					onEntryAction={(id) => setOpened(entries.find((entry) => entry.id === id) ?? null)}
					onPageChange={page}
					now={nowCell}
					nowLabel={t("now")}
				/>
			</div>
			{calendar.waitlist ? <WaitlistNote counts={calendar.waitlist} /> : null}
			<AccessNote isOwner={isOwner} />
			{isOwner ? (
				<p>
					<Link href={PRO_ROUTES.agendaSettings} className="link inline-flex min-h-11 items-center">
						{t("settings")}
					</Link>
				</p>
			) : null}
			{adding ? (
				<AddEntryDialog
					key={`${adding.date.toString()}-${adding.minute}`}
					organizationId={calendar.organizationId}
					calendar={calendar}
					initial={adding}
					isOpen
					onOpenChange={(open) => {
						if (!open) setAdding(null);
					}}
				/>
			) : null}
			{opened ? (
				<EntryDialog
					key={opened.id}
					organizationId={calendar.organizationId}
					entry={opened}
					timeZone={timeZone}
					nowMs={nowMs ?? Date.now()}
					isOpen
					onOpenChange={(open) => {
						if (!open) setOpened(null);
					}}
				/>
			) : null}
		</div>
	);
}

/** How many people wait for an earlier slot, by reason: all the practice learns of them. */
function WaitlistNote({ counts }: { counts: NonNullable<AgendaCalendar["waitlist"]> }) {
	const t = useTranslations("Agenda.week.waitlist");
	const headingId = useId();
	return (
		<section aria-labelledby={headingId} className="flex flex-col gap-2">
			<h2 id={headingId} className="type-subtitle text-ink">
				{t("title")}
			</h2>
			{counts.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<FieldList>
					{counts.map((count) => (
						<FieldRow
							key={count.typeId}
							label={count.name}
							value={t("people", { count: count.people })}
							emptyLabel={t("none")}
						/>
					))}
				</FieldList>
			)}
		</section>
	);
}

"use client";

import {
	Button,
	buttonClass,
	ChevronLeftIcon,
	ChevronRightIcon,
	EmptyState,
	ListBoxItem,
	Notice,
	Select,
	SkeletonText,
} from "@apercura/ui";
import type { CalendarDate } from "@internationalized/date";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "~/i18n/navigation";
import { dayBounds, instantToLocalDate, localMinutes } from "~/lib/agenda-time";
import { useTRPC } from "~/trpc/client";
import { AddEntryDialog } from "../agenda/add-entry-dialog";
import { isOver, professionalName, useAgendaCalendars } from "../agenda/agenda-calendars";
import {
	AccessNote,
	type AgendaEntry,
	sectionHeading,
	useAgendaFormat,
	useHomeVisitLabel,
} from "../agenda/agenda-shared";
import { EntryDialog } from "../agenda/entry-dialog";
import { nextFreeStart } from "../agenda/next-free";
import { TodayDayTable } from "../agenda/today-day";
import { TodayRequests } from "../agenda/today-requests";

const DAY_MS = 86_400_000;
/** The requests waiting for an answer, as far as `agenda.list` reads at once. */
const REQUEST_DAYS = 42;
const EVERYONE = "all";

/** The clock, from the first render in the browser on: the day depends on it. */
function useClock() {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 60_000);
		return () => window.clearInterval(timer);
	}, []);
	return now;
}

/**
 * A structure's day, for its manager and its secretaries: the appointments of every agenda it runs
 * in time order, each with its professional, the requests waiting for an answer, and a filter by
 * professional. An entry is added to one professional's agenda, so once one is chosen.
 */
export function StructureDay({
	organizationId,
	isOwner,
	homeRounds,
}: {
	organizationId: string;
	isOwner: boolean;
	/** Whether rounds of home visits are offered (FEATURE_HOME_ROUNDS). */
	homeRounds: boolean;
}) {
	const t = useTranslations("StructureAgendas.agenda");
	const tToday = useTranslations("Agenda.today");
	const tWeek = useTranslations("Agenda.week");
	const tCommon = useTranslations("Agenda.common");
	const tRounds = useTranslations("HomeRounds.page");
	const trpc = useTRPC();
	const clock = useClock();
	const nowMs = clock ?? 0;
	const calendarsQuery = useAgendaCalendars([organizationId]);
	const { calendars } = calendarsQuery;
	const [chosen, setChosen] = useState<string>(EVERYONE);
	const [anchor, setAnchor] = useState<CalendarDate | null>(null);
	const [opened, setOpened] = useState<AgendaEntry | null>(null);
	const [adding, setAdding] = useState<"appointment" | "block" | null>(null);
	const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

	// They are all at the structure's place: one time zone.
	const timeZone = calendars[0]?.timeZone ?? "Europe/Paris";
	const today = instantToLocalDate(nowMs, timeZone);
	const date = anchor ?? today;
	const [dayStart, dayEnd] = dayBounds(date, timeZone);
	const hourMs = Math.floor(nowMs / 3_600_000) * 3_600_000;
	const calendarId = chosen === EVERYONE ? undefined : chosen;
	const ready = clock !== null && calendars.length > 0;
	const dayQuery = useQuery({
		...trpc.agenda.list.queryOptions({
			organizationId,
			calendarId,
			from: new Date(dayStart),
			to: new Date(dayEnd),
		}),
		enabled: ready,
	});
	const requestsQuery = useQuery({
		...trpc.agenda.list.queryOptions({
			organizationId,
			calendarId,
			from: new Date(hourMs - 3_600_000),
			to: new Date(hourMs + REQUEST_DAYS * DAY_MS - 3_600_000),
			statuses: ["pending"],
		}),
		enabled: ready,
	});
	const format = useAgendaFormat(timeZone);
	const homeVisit = useHomeVisitLabel();

	if (calendarsQuery.isPending || clock === null) {
		return <SkeletonText lines={5} label={tWeek("loading")} />;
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
	if (calendars.length === 0) {
		return (
			<EmptyState
				title={t("none.title")}
				description={isOwner ? t("none.bodyOwner") : t("none.bodyTeam")}
				action={
					isOwner ? (
						<Link
							href={{ pathname: "/pro/structures/[id]/agendas", params: { id: organizationId } }}
							className={buttonClass("ink")}
						>
							{t("none.action")}
						</Link>
					) : undefined
				}
			/>
		);
	}

	const entries = (dayQuery.data ?? []).filter(
		(entry) => entry.kind === "block" || entry.status !== "held",
	);
	const requests = (requestsQuery.data ?? []).filter((entry) => entry.status === "pending");
	// The professional first, then where when the patient is seen at home.
	const where = (entry: AgendaEntry) => {
		const calendar = calendars.find((item) => item.id === entry.calendarId);
		return (
			[calendar ? professionalName(calendar) : null, homeVisit(entry)]
				.filter(Boolean)
				.join(" · ") || null
		);
	};
	// The agendas the structure runs, and the one chosen; one that is over shows with the others.
	const running = calendars.filter((calendar) => calendar.hosting !== null);
	const selected =
		calendars.find((calendar) => calendar.id === chosen) ??
		(running.length === 1 ? running[0] : undefined);
	const addTo = selected && !isOver(selected, true) ? selected : undefined;

	return (
		<div className="flex flex-col gap-10">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<Select
					label={t("professional")}
					selectedKey={chosen}
					onSelectionChange={(key) => key !== null && setChosen(String(key))}
					className="w-full max-w-sm"
				>
					<ListBoxItem key={EVERYONE} id={EVERYONE} textValue={t("everyone")}>
						{t("everyone")}
					</ListBoxItem>
					{running.map((calendar) => (
						<ListBoxItem key={calendar.id} id={calendar.id} textValue={professionalName(calendar)}>
							{professionalName(calendar)}
						</ListBoxItem>
					))}
				</Select>
				<nav aria-label={t("days")} className="flex flex-wrap items-center gap-2">
					<Button
						intent="ink"
						size="icon"
						aria-label={tWeek("previousDay")}
						onPress={() => setAnchor(date.subtract({ days: 1 }))}
					>
						<ChevronLeftIcon className="size-5" />
					</Button>
					<Button intent="ink" onPress={() => setAnchor(null)}>
						{tWeek("current")}
					</Button>
					<Button
						intent="ink"
						size="icon"
						aria-label={tWeek("nextDay")}
						onPress={() => setAnchor(date.add({ days: 1 }))}
					>
						<ChevronRightIcon className="size-5" />
					</Button>
				</nav>
			</div>
			{notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

			<section aria-labelledby="today-day" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-baseline justify-between gap-3">
					<h2 id="today-day" className={sectionHeading}>
						{format.localDay(date)}
					</h2>
					<div className="flex flex-wrap gap-3">
						{addTo ? (
							<>
								<Button intent="ink" onPress={() => setAdding("appointment")}>
									{tToday("actions.add")}
								</Button>
								<Button intent="ink" onPress={() => setAdding("block")}>
									{tToday("actions.block")}
								</Button>
							</>
						) : null}
						{selected ? (
							<Link
								href={{
									pathname: "/pro/structures/[id]/agenda",
									params: { id: organizationId },
									query: { calendrier: selected.id, jour: date.toString() },
								}}
								className={buttonClass("ink")}
							>
								{tToday("actions.week")}
							</Link>
						) : null}
						{selected && homeRounds ? (
							<Link
								href={{
									pathname: "/pro/structures/[id]/agenda",
									params: { id: organizationId },
									query: { calendrier: selected.id, jour: date.toString(), vue: "tournee" },
								}}
								className={buttonClass("ink")}
							>
								{tRounds("link")}
							</Link>
						) : null}
					</div>
				</div>
				{selected ? null : <p className="text-meta text-ink-muted">{t("choose")}</p>}
				{selected && isOver(selected, true) ? (
					<Notice tone="info" role="none">
						{t("over")}
					</Notice>
				) : null}
				{dayQuery.isPending ? (
					<SkeletonText lines={4} label={tToday("day.heading")} />
				) : dayQuery.isError ? (
					<Notice tone="error">{tCommon("loadFailed")}</Notice>
				) : entries.length === 0 ? (
					<p className="text-body text-ink">{t("emptyDay")}</p>
				) : (
					<TodayDayTable
						organizationOf={() => organizationId}
						entries={entries}
						timeZone={timeZone}
						nowMs={nowMs}
						where={where}
						onOpen={setOpened}
						onNotice={setNotice}
					/>
				)}
			</section>

			<section aria-labelledby="structure-requests" className="flex flex-col gap-4">
				<h2 id="structure-requests" className={sectionHeading}>
					{tToday("requests.heading")}
				</h2>
				{requestsQuery.isPending ? (
					<SkeletonText lines={2} label={tToday("requests.heading")} />
				) : requestsQuery.isError ? (
					<Notice tone="error">{tCommon("loadFailed")}</Notice>
				) : requests.length === 0 ? (
					<p className="text-body text-ink">{tToday("requests.empty")}</p>
				) : (
					<TodayRequests
						organizationOf={() => organizationId}
						requests={requests}
						timeZone={timeZone}
						where={where}
						onNotice={setNotice}
					/>
				)}
			</section>

			<AccessNote isOwner={false} />

			{opened ? (
				<EntryDialog
					key={opened.id}
					organizationId={organizationId}
					entry={opened}
					timeZone={timeZone}
					nowMs={nowMs}
					isOpen
					onOpenChange={(open) => {
						if (!open) setOpened(null);
					}}
				/>
			) : null}
			{adding && addTo ? (
				<AddEntryDialog
					organizationId={organizationId}
					calendar={addTo}
					initial={
						date.compare(today) !== 0
							? { date, minute: 9 * 60 }
							: adding === "appointment"
								? nextFreeStart({
										calendar: addTo,
										day: entries.filter((entry) => entry.calendarId === addTo.id),
										today,
										nowMs,
										dayEnd,
									})
								: {
										date: today,
										minute: Math.min(23 * 60, Math.ceil(localMinutes(nowMs, timeZone) / 30) * 30),
									}
					}
					defaultKind={adding}
					isOpen
					onOpenChange={(open) => {
						if (!open) setAdding(null);
					}}
				/>
			) : null}
		</div>
	);
}

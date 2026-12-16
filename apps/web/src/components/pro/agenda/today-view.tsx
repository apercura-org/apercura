"use client";

import { formatPhoneFr } from "@apercura/core";
import { Badge, Button, buttonClass, EmptyState, Notice, SkeletonText } from "@apercura/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Link } from "~/i18n/navigation";
import { dayBounds, instantToLocalDate, localMinutes } from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { AddEntryDialog } from "./add-entry-dialog";
import {
	AccessNote,
	type AgendaCalendar,
	type AgendaEntry,
	placeName,
	sectionHeading,
	useAgendaFormat,
	useHomeVisitLabel,
	usePatientName,
} from "./agenda-shared";
import { EntryDialog } from "./entry-dialog";
import { nextFreeStart } from "./next-free";
import { TodayDayTable } from "./today-day";
import { TodayRequests } from "./today-requests";

const DAY_MS = 86_400_000;

function useClock() {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 60_000);
		return () => window.clearInterval(timer);
	}, []);
	return now;
}

/**
 * "Today": the next patient, the day's appointments in time order, the requests waiting for an
 * answer, and the quick actions (cancel with a message, no-show, block a time slot).
 */
export function TodayView({
	organizationId,
	isOwner,
}: {
	organizationId: string;
	isOwner: boolean;
}) {
	const t = useTranslations("Agenda.today");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const nowMs = useClock();
	const calendarsQuery = useQuery(trpc.agenda.calendars.queryOptions({ organizationId }));
	const calendars = calendarsQuery.data ?? [];
	const main = calendars[0];
	const timeZone = main?.timeZone ?? "Europe/Paris";
	const today = instantToLocalDate(nowMs, timeZone);
	const [dayStart, dayEnd] = dayBounds(today, timeZone);
	// Rounded to the hour so the query key (and the audited read) does not change every minute.
	const hourMs = Math.floor(nowMs / 3_600_000) * 3_600_000;
	const dayQuery = useQuery({
		...trpc.agenda.list.queryOptions({
			organizationId,
			from: new Date(dayStart),
			to: new Date(dayEnd),
		}),
		enabled: main !== undefined,
	});
	const requestsQuery = useQuery({
		...trpc.agenda.list.queryOptions({
			organizationId,
			from: new Date(hourMs - 3_600_000),
			to: new Date(hourMs + 42 * DAY_MS - 3_600_000),
			statuses: ["pending"],
		}),
		enabled: main !== undefined,
	});
	const format = useAgendaFormat(timeZone);
	const patientName = usePatientName();
	const homeVisit = useHomeVisitLabel();
	const tVideo = useTranslations("Teleconsultation.place");
	const [opened, setOpened] = useState<AgendaEntry | null>(null);
	const [adding, setAdding] = useState<"appointment" | "block" | null>(null);
	const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

	const byId = useMemo(
		() => new Map<string, AgendaCalendar>(calendars.map((calendar) => [calendar.id, calendar])),
		[calendars],
	);
	const day = (dayQuery.data ?? []).filter(
		(entry) => entry.kind === "block" || entry.status !== "held",
	);
	const appointments = day.filter((entry) => entry.kind === "appointment");
	const next = appointments.find(
		(entry) =>
			(entry.status === "confirmed" || entry.status === "pending") &&
			entry.endsAt.getTime() > nowMs,
	);
	const requests = (requestsQuery.data ?? []).filter((entry) => entry.status === "pending");

	if (calendarsQuery.isPending) {
		return <SkeletonText lines={5} label={tCommon("patient")} />;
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
	if (!main) {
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

	const where = (entry: AgendaEntry) => {
		const home = homeVisit(entry);
		if (home) {
			return home;
		}
		if (entry.video) {
			return tVideo("byVideo");
		}
		const calendar = byId.get(entry.calendarId);
		return calendars.length > 1 && calendar ? placeName(calendar, "") : null;
	};

	return (
		<div className="flex flex-col gap-12">
			<p className="text-lead text-ink">{format.localDay(today)}</p>
			{notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

			<section aria-labelledby="today-next" className="flex flex-col gap-4">
				<h2 id="today-next" className={sectionHeading}>
					{t("next.heading")}
				</h2>
				{dayQuery.isPending ? (
					<SkeletonText lines={2} label={t("next.heading")} />
				) : next ? (
					<div className="flex flex-col gap-1">
						<p className="type-headline tabular text-ink">{format.time(next.startsAt)}</p>
						<p className="text-lead text-ink">
							{patientName(next)}
							{next.typeName ? ` · ${next.typeName}` : ""}
						</p>
						<p className="flex flex-wrap items-center gap-3 text-meta text-ink-muted">
							{next.status === "pending" ? <Badge>{tCommon("status.pending")}</Badge> : null}
							{next.patient?.isNew ? <Badge>{tCommon("newPatient")}</Badge> : null}
							{next.patient?.phone ? (
								<a href={`tel:${next.patient.phone}`} className="tabular text-ink underline">
									{formatPhoneFr(next.patient.phone)}
								</a>
							) : (
								<span>{tCommon("noPhone")}</span>
							)}
							{where(next) ? <span>{where(next)}</span> : null}
						</p>
						{next.unreachable ? <Notice tone="error">{tCommon("unreachable")}</Notice> : null}
						{next.busyElsewhere ? (
							<Notice tone="info" role="none">
								{tCommon("busyElsewhere")}
							</Notice>
						) : null}
					</div>
				) : (
					<p className="text-body text-ink">
						{appointments.length > 0 ? t("next.none") : t("next.empty")}
					</p>
				)}
			</section>

			<section aria-labelledby="today-day" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-baseline justify-between gap-3">
					<h2 id="today-day" className={sectionHeading}>
						{t("day.heading")}
					</h2>
					<div className="flex flex-wrap gap-3">
						<Button intent="ink" onPress={() => setAdding("appointment")}>
							{t("actions.add")}
						</Button>
						<Button intent="ink" onPress={() => setAdding("block")}>
							{t("actions.block")}
						</Button>
						<Link href={PRO_ROUTES.agenda} className={buttonClass("ink")}>
							{t("actions.week")}
						</Link>
					</div>
				</div>
				{dayQuery.isPending ? (
					<SkeletonText lines={4} label={t("day.heading")} />
				) : dayQuery.isError ? (
					<Notice tone="error">{tCommon("loadFailed")}</Notice>
				) : day.length === 0 ? null : (
					// An empty day is said once, under "Next patient".
					<TodayDayTable
						organizationId={organizationId}
						entries={day}
						timeZone={timeZone}
						nowMs={nowMs}
						where={where}
						onOpen={setOpened}
						onNotice={setNotice}
					/>
				)}
			</section>

			<section aria-labelledby="today-requests" className="flex flex-col gap-4">
				<h2 id="today-requests" className={sectionHeading}>
					{t("requests.heading")}
				</h2>
				<p className="max-w-[65ch] text-meta text-ink-muted">{t("requests.lead")}</p>
				{requestsQuery.isPending ? (
					<SkeletonText lines={2} label={t("requests.heading")} />
				) : requests.length === 0 ? (
					<p className="text-body text-ink">{t("requests.empty")}</p>
				) : (
					<TodayRequests
						organizationId={organizationId}
						requests={requests}
						timeZone={timeZone}
						where={where}
						onNotice={setNotice}
					/>
				)}
			</section>

			<AccessNote isOwner={isOwner} />

			{opened ? (
				<EntryDialog
					key={opened.id}
					organizationId={organizationId}
					entry={opened}
					timeZone={byId.get(opened.calendarId)?.timeZone ?? timeZone}
					nowMs={nowMs}
					isOpen
					onOpenChange={(open) => {
						if (!open) setOpened(null);
					}}
				/>
			) : null}
			{adding ? (
				<AddEntryDialog
					organizationId={organizationId}
					calendar={main}
					initial={
						adding === "appointment"
							? nextFreeStart({ calendar: main, day, today, nowMs, dayEnd })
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

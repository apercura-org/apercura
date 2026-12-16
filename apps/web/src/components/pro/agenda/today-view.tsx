"use client";

import { formatPhoneFr } from "@apercura/core";
import { Badge, Button, buttonClass, EmptyState, Notice, SkeletonText } from "@apercura/ui";
import { type UseQueryResult, useQueries } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Link } from "~/i18n/navigation";
import { dayBounds, instantToLocalDate, localMinutes } from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { AddEntryDialog } from "./add-entry-dialog";
import { type HostedOrganization, UnreadAgendas, useAgendaCalendars } from "./agenda-calendars";
import {
	AccessNote,
	type AgendaEntry,
	placeName,
	sectionHeading,
	useAgendaFormat,
	useHomeVisitLabel,
	usePatientName,
} from "./agenda-shared";
import { EntryDialog } from "./entry-dialog";
import { nextFreeStart } from "./next-free";
import { readTogether } from "./read-together";
import { TodayDayTable } from "./today-day";
import { TodayRequests } from "./today-requests";

const DAY_MS = 86_400_000;

const NO_STRUCTURE: readonly HostedOrganization[] = [];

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
	hosted = NO_STRUCTURE,
}: {
	organizationId: string;
	isOwner: boolean;
	/** The structures that run an agenda for this practitioner: their day is one. */
	hosted?: readonly HostedOrganization[];
}) {
	const t = useTranslations("Agenda.today");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const nowMs = useClock();
	const organizations = [organizationId, ...hosted.map((structure) => structure.organizationId)];
	const calendarsQuery = useAgendaCalendars(organizations);
	const { calendars } = calendarsQuery;
	// Where an entry is added: never an agenda a structure is about to stop running.
	const main = calendars.find((calendar) => calendar.hosting !== "ending") ?? calendars[0];
	const timeZone = main?.timeZone ?? "Europe/Paris";
	const today = instantToLocalDate(nowMs, timeZone);
	const [dayStart, dayEnd] = dayBounds(today, timeZone);
	// Rounded to the hour so the query key (and the audited read) does not change every minute.
	const hourMs = Math.floor(nowMs / 3_600_000) * 3_600_000;
	const byId = useMemo(
		() => new Map(calendars.map((calendar) => [calendar.id, calendar])),
		[calendars],
	);
	/** The entries of several agendas as one, in time order. */
	const together = (results: UseQueryResult<AgendaEntry[], unknown>[]) => ({
		...readTogether(results, organizations),
		refetch: () => Promise.all(results.map((result) => result.refetch())),
		// An entry is shown, and changed, with its calendar: without it, it is one of the unread.
		entries: results
			.flatMap((result) => result.data ?? [])
			.filter((entry) => byId.has(entry.calendarId))
			.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
	});
	const dayQuery = useQueries({
		queries: organizations.map((id) => ({
			...trpc.agenda.list.queryOptions({
				organizationId: id,
				from: new Date(dayStart),
				to: new Date(dayEnd),
			}),
			enabled: main !== undefined,
		})),
		combine: together,
	});
	const requestsQuery = useQueries({
		queries: organizations.map((id) => ({
			...trpc.agenda.list.queryOptions({
				organizationId: id,
				from: new Date(hourMs - 3_600_000),
				to: new Date(hourMs + 42 * DAY_MS - 3_600_000),
				statuses: ["pending"],
			}),
			enabled: main !== undefined,
		})),
		combine: together,
	});
	const format = useAgendaFormat(timeZone);
	const patientName = usePatientName();
	const homeVisit = useHomeVisitLabel();
	const tVideo = useTranslations("Teleconsultation.place");
	const [opened, setOpened] = useState<AgendaEntry | null>(null);
	const [adding, setAdding] = useState<"appointment" | "block" | null>(null);
	const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

	const organizationOf = (entry: AgendaEntry) =>
		byId.get(entry.calendarId)?.organizationId ?? organizationId;
	const day = dayQuery.entries.filter((entry) => entry.kind === "block" || entry.status !== "held");
	const appointments = day.filter((entry) => entry.kind === "appointment");
	const next = appointments.find(
		(entry) =>
			(entry.status === "confirmed" || entry.status === "pending") &&
			entry.endsAt.getTime() > nowMs,
	);
	const requests = requestsQuery.entries.filter((entry) => entry.status === "pending");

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
	const reads = [calendarsQuery, dayQuery, requestsQuery];
	const unreadAgendas = (
		<UnreadAgendas
			hosted={hosted}
			unread={reads.flatMap((query) => query.unread)}
			onRetry={() => void Promise.all(reads.map((query) => query.refetch()))}
		/>
	);
	// Without a practice agenda, a structure's that could not be read is no reason to offer one.
	if (!main && calendarsQuery.unread.length > 0) {
		return unreadAgendas;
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
			{unreadAgendas}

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
						organizationOf={organizationOf}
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
						organizationOf={organizationOf}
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
					organizationId={organizationOf(opened)}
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
					organizationId={main.organizationId}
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

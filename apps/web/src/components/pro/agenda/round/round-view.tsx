"use client";

import {
	Button,
	buttonClass,
	ChevronLeftIcon,
	ChevronRightIcon,
	EmptyState,
	Notice,
	SkeletonText,
} from "@apercura/ui";
import type { CalendarDate } from "@internationalized/date";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "~/i18n/navigation";
import { instantToLocalDate, parseIsoDate } from "~/lib/agenda-time";
import { PRO_ROUTES } from "~/lib/pro-routes";
import { useTRPC } from "~/trpc/client";
import { PrintButton } from "../../print-button";
import {
	CalendarSelect,
	type HostedOrganization,
	NO_STRUCTURE,
	UnreadAgendas,
	useAgendaCalendars,
} from "../agenda-calendars";
import { AccessNote, useAgendaFormat } from "../agenda-shared";
import { RoundProposal } from "./round-proposal";
import { type RoundStop, useDuration } from "./round-shared";
import { RoundStops } from "./round-stops";

/**
 * The round of home visits of one day: its stops in order with the travel between them, what does
 * not fit, and a shorter order to confirm. `round-sheet` is what the print stylesheet keeps.
 */
export function RoundView({
	organizationId,
	isOwner,
	initialDay,
	initialCalendarId,
	hosted = NO_STRUCTURE,
	byProfessional = false,
}: {
	organizationId: string;
	isOwner: boolean;
	initialDay: string | undefined;
	initialCalendarId: string | null;
	/** The structures that run an agenda for this practitioner: shown among their places. */
	hosted?: readonly HostedOrganization[];
	/** A structure's agendas, told apart by professional; its page has its own way back. */
	byProfessional?: boolean;
}) {
	const t = useTranslations("HomeRounds.page");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	// The server does not know the hour it will be read at: "today" comes with the browser.
	const [nowMs, setNowMs] = useState<number | null>(null);
	useEffect(() => setNowMs(Date.now()), []);
	const [anchor, setAnchor] = useState<CalendarDate | null>(() => parseIsoDate(initialDay));
	const [calendarId, setCalendarId] = useState<string | null>(initialCalendarId);
	const calendarsQuery = useAgendaCalendars([
		organizationId,
		...hosted.map((structure) => structure.organizationId),
	]);
	const { calendars } = calendarsQuery;
	const calendar = calendars.find((item) => item.id === calendarId) ?? calendars[0] ?? null;
	const timeZone = calendar?.timeZone ?? "Europe/Paris";
	const date = anchor ?? (nowMs === null ? null : instantToLocalDate(nowMs, timeZone));
	const day = {
		organizationId: calendar?.organizationId ?? organizationId,
		calendarId: calendar?.id ?? "",
		date: date?.toString() ?? "",
	};
	const round = useQuery({
		...trpc.homeRounds.day.queryOptions(day),
		enabled: calendar !== null && date !== null,
	});
	const format = useAgendaFormat(timeZone);
	const duration = useDuration();
	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: trpc.homeRounds.pathKey() }),
			queryClient.invalidateQueries({ queryKey: trpc.agenda.pathKey() }),
		]);
	// Pending until the round is read again, so that the box never shows its former state.
	const setMovable = useMutation(
		trpc.homeRounds.setMovable.mutationOptions({ onSettled: () => refresh() }),
	);
	const retry = (refetch: () => unknown) => (
		<Notice tone="error">
			{tCommon("loadFailed")}{" "}
			<Button intent="quiet" onPress={() => void refetch()}>
				{tCommon("retry")}
			</Button>
		</Notice>
	);

	if (calendarsQuery.isError) return retry(calendarsQuery.refetch);
	if (calendarsQuery.isPending || date === null) {
		return <SkeletonText lines={4} label={t("loading")} />;
	}
	const unreadAgendas = (
		<UnreadAgendas
			hosted={hosted}
			unread={calendarsQuery.unread}
			onRetry={() => void calendarsQuery.refetch()}
		/>
	);
	// Without a practice agenda, a structure's that could not be read is no reason to offer one.
	if (!calendar && calendarsQuery.unread.length > 0) return unreadAgendas;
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

	const onMovable = (stop: RoundStop, movable: boolean) =>
		setMovable.mutate({
			organizationId: calendar.organizationId,
			appointmentId: stop.id,
			movable,
		});
	const visits = round.data?.stops.filter((stop) => stop.kind === "visit") ?? [];
	const late = round.data?.stops.filter((stop) => stop.lateMin > 0).length ?? 0;

	return (
		<div className="round-sheet flex flex-col gap-8">
			<div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
				<CalendarSelect
					calendars={calendars}
					value={calendar.id}
					onChange={setCalendarId}
					byProfessional={byProfessional}
				/>
				<nav aria-label={t("days")} className="flex flex-wrap items-center gap-2">
					<Button
						intent="ink"
						size="icon"
						aria-label={t("previous")}
						onPress={() => setAnchor(date.subtract({ days: 1 }))}
					>
						<ChevronLeftIcon className="size-5" />
					</Button>
					<Button intent="ink" onPress={() => setAnchor(null)}>
						{t("today")}
					</Button>
					<Button
						intent="ink"
						size="icon"
						aria-label={t("next")}
						onPress={() => setAnchor(date.add({ days: 1 }))}
					>
						<ChevronRightIcon className="size-5" />
					</Button>
				</nav>
			</div>

			{unreadAgendas}
			<section aria-labelledby="round-stops" className="flex flex-col gap-4">
				<h2 className="type-title text-ink" aria-live="polite">
					{format.localDay(date)}
				</h2>
				<h3 id="round-stops" className="sr-only">
					{t("stops")}
				</h3>
				{round.isPending ? (
					<SkeletonText lines={5} label={t("loading")} />
				) : round.isError ? (
					retry(round.refetch)
				) : visits.length === 0 ? (
					<p className="text-body text-ink">{t("empty")}</p>
				) : (
					<>
						<p className="text-lead text-ink tabular">
							{t("total", { duration: duration(round.data.totalMin) })}
						</p>
						{late > 0 ? <Notice tone="error">{t("lateCount", { count: late })}</Notice> : null}
						<RoundStops
							round={round.data}
							saving={setMovable.isPending ? (setMovable.variables ?? null) : null}
							onMovable={onMovable}
						/>
						{setMovable.isError ? <Notice tone="error">{t("failed")}</Notice> : null}
						<p className="text-meta text-ink-muted tabular">
							{t("backToPractice", { duration: duration(round.data.returnMin) })}
						</p>
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("estimate")}</p>
						<p className="max-w-[65ch] text-meta text-ink-muted print:hidden">{t("mapHint")}</p>
					</>
				)}
			</section>

			{round.data && visits.length > 0 ? (
				<>
					<RoundProposal
						key={`${calendar.id}-${day.date}`}
						day={day}
						round={round.data}
						isSaving={setMovable.isPending}
						onMoved={refresh}
					/>
					<div className="flex flex-col gap-2 print:hidden">
						<div>
							<PrintButton label={t("print")} />
						</div>
						<p className="max-w-[65ch] text-meta text-ink-muted">{t("printNote")}</p>
					</div>
				</>
			) : null}
			<div className="flex flex-col gap-2 print:hidden">
				<AccessNote isOwner={isOwner} />
				{byProfessional ? null : (
					<p>
						<Link href={PRO_ROUTES.agenda} className="link inline-flex min-h-11 items-center">
							{t("back")}
						</Link>
					</p>
				)}
			</div>
		</div>
	);
}

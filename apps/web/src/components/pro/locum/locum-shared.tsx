"use client";

import type {
	DayPart,
	EngagementStatus,
	MissionStatus,
	ProposalStatus,
} from "@apercura/core/locum";
import { Badge, Button, Notice, SkeletonText } from "@apercura/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type DateTimeFormatOptions, useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import { errorCode } from "../agenda/agenda-shared";

export type Result = { tone: "success" | "error"; text: string } | null;

const onVisibility = (changed: () => void) => {
	document.addEventListener("visibilitychange", changed);
	return () => document.removeEventListener("visibilitychange", changed);
};
/** Whether someone can be looking: what loaded in a tab behind has not been read. */
export const useVisible = () =>
	useSyncExternalStore(
		onVisibility,
		() => document.visibilityState === "visible",
		() => false,
	);

/**
 * Settles the person's alerts about what is on screen, each time it moves: `shown` names that
 * state (null: nobody was told of it) and `settle` says it was seen.
 */
export function useSettledAlerts(shown: string | null, settle: () => Promise<unknown>) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const visible = useVisible();
	const { mutate } = useMutation({
		mutationFn: settle,
		onSuccess: () => {
			for (const queryKey of [
				trpc.notifications.unread.queryKey(),
				trpc.notifications.list.pathKey(),
			]) {
				void queryClient.invalidateQueries({ queryKey });
			}
		},
	});
	const told = useRef<string | null>(null);
	useEffect(() => {
		if (!visible || shown === null || shown === told.current) return;
		told.current = shown;
		mutate();
	}, [visible, shown, mutate]);
}

/** Codes of the replacement services that have their own sentence. */
const KNOWN_ERRORS = [
	"NOT_ELIGIBLE",
	"PRACTICE_NOT_ELIGIBLE",
	"LOCUM_NOT_ELIGIBLE",
	"PROFILE_REQUIRED",
	"UNKNOWN_SITE",
	"SITE_NOT_LOCATED",
	"PAST_DAYS",
	"INVALID_DAYS",
	"STALE_REVISION",
	"MISSION_NOT_OPEN",
	"MISSION_EXPIRED",
	"TRANSITION_REFUSED",
	"OWN_PRACTICE",
	"WRONG_PROFESSION",
	"WRONG_SPECIALTY",
	"ALREADY_APPLIED",
	"DECLINED",
	"APPLICATION_CLOSED",
	"TERMS_CHANGED",
	"PROPOSAL_CLOSED",
	"PROPOSAL_LIMIT",
	"FAVOURITES_FULL",
	"CONVERSATION_CLOSED",
	"TOO_MANY_REQUESTS",
	"STUDENTS_REFUSED",
	"LICENCE_ENDS",
	"LICENCE_PENDING",
	"LICENCE_OVER",
	"LICENCE_INVALID",
	"BAD_DOCUMENT",
	"PAGE_HELD",
] as const;

/** Civil days, as the replacement pages print them. */
export function useCivilDate() {
	const format = useFormatter();
	const date = (iso: string, options: DateTimeFormatOptions) => {
		const parsed = parseIsoDate(iso);
		return parsed ? format.dateTime(noonOf(parsed), { timeZone: "UTC", ...options }) : iso;
	};
	return {
		day: (iso: string) =>
			date(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
		shortDay: (iso: string) => date(iso, { day: "numeric", month: "short", year: "numeric" }),
	};
}

/** The sentence of a refusal, with the day it names when it has one (`CODE:day`), or the generic one. */
export function useLocumError() {
	const t = useTranslations("Locum.errors");
	const tCommon = useTranslations("Agenda.common");
	const { shortDay } = useCivilDate();
	return (error: unknown): string => {
		const [name, day = ""] = errorCode(error)?.split(":") ?? [];
		const code = KNOWN_ERRORS.find((known) => known === name);
		return code ? t(code, { date: shortDay(day) }) : tCommon("failed");
	};
}

interface Titled {
	title: string | null;
	listingSlug: string;
	town: string | null;
}

interface Rated {
	retrocessionPercent: number | null;
	dailyMinimumCents: number | null;
}

/** The words every replacement screen shares: titles, days, rates. */
export function useLocumText(labels: LocumLabels) {
	const t = useTranslations("Locum.common");
	const format = useFormatter();
	const { day, shortDay } = useCivilDate();
	const occupation = (slug: string) => labels[slug] ?? slug;
	return {
		occupation,
		/** The practice's title, or the facts: what is replaced and where. */
		title: ({ title, listingSlug, town }: Titled) =>
			title ??
			(town
				? t("generatedTitle", { occupation: occupation(listingSlug), town })
				: occupation(listingSlug)),
		day,
		shortDay,
		period: (startsOn: string, endsOn: string) =>
			startsOn === endsOn
				? shortDay(startsOn)
				: t("period", { from: shortDay(startsOn), to: shortDay(endsOn) }),
		part: (part: DayPart) => t(`part.${part}`),
		/** The last moment to answer, at the practice's clock. */
		moment: (at: Date, timeZone: string) =>
			format.dateTime(at, {
				timeZone,
				day: "numeric",
				month: "long",
				hour: "2-digit",
				minute: "2-digit",
			}),
		rates: ({ retrocessionPercent, dailyMinimumCents }: Rated): string[] => [
			...(retrocessionPercent === null
				? []
				: [
						t("retrocession", {
							percent: format.number(retrocessionPercent / 100, {
								style: "percent",
								maximumFractionDigits: 2,
							}),
						}),
					]),
			...(dailyMinimumCents === null
				? []
				: [
						t("dailyMinimum", {
							amount: format.number(dailyMinimumCents / 100, {
								style: "currency",
								currency: "EUR",
								maximumFractionDigits: dailyMinimumCents % 100 === 0 ? 0 : 2,
							}),
						}),
					]),
		],
	};
}

/** Each rate on its own line. */
export function Rates({ lines }: { lines: readonly string[] }) {
	return (
		<span className="flex flex-col">
			{lines.map((line) => (
				<span key={line} className="tabular">
					{line}
				</span>
			))}
		</span>
	);
}

export function MissionBadge({ status, waiting }: { status: MissionStatus; waiting?: boolean }) {
	const t = useTranslations("Locum.common");
	return <Badge>{waiting ? t("missionStatus.toReopen") : t(`missionStatus.${status}`)}</Badge>;
}

/** A request and, once it is over, why. */
export function ProposalState({
	status,
	reason,
}: {
	status: ProposalStatus;
	reason: string | null;
}) {
	const t = useTranslations("Locum.common");
	return (
		<span className="flex flex-col items-start gap-1">
			<Badge>{t(`proposalStatus.${status}`)}</Badge>
			{status === "closed" ? (
				<span className="text-meta text-ink-muted">
					{t(`proposalReason.${(reason ?? "expired") as "expired"}`)}
				</span>
			) : null}
		</span>
	);
}

export function EngagementBadge({ status }: { status: EngagementStatus }) {
	const t = useTranslations("Locum.common");
	return (
		<Badge tone={status === "confirmed" ? "stamp" : "ink"}>{t(`engagementStatus.${status}`)}</Badge>
	);
}

/** What the lists read of a paged query. */
interface PagedQuery {
	isPending: boolean;
	isError: boolean;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	refetch: () => unknown;
	fetchNextPage: () => unknown;
}

/** A paged list: its loading and failed states, the rows, then "show more". */
export function PagedList({
	query,
	label,
	children,
}: {
	query: PagedQuery;
	/** Names the list while it loads. */
	label: string;
	children: ReactNode;
}) {
	const t = useTranslations("Locum.common");
	const tCommon = useTranslations("Agenda.common");
	if (query.isPending) return <SkeletonText lines={5} label={label} />;
	if (query.isError) {
		return (
			<Notice tone="error">
				{t("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void query.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	return (
		<div className="flex flex-col gap-6">
			{children}
			{query.hasNextPage ? (
				<div>
					<Button
						intent="ink"
						isPending={query.isFetchingNextPage}
						onPress={() => void query.fetchNextPage()}
					>
						{t("more")}
					</Button>
				</div>
			) : null}
		</div>
	);
}

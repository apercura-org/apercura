"use client";

import { Badge, Button, Notice, SkeletonText } from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import { useTRPC } from "~/trpc/client";

/** The practice's conversations about its appointments, latest first, without a word of them. */
export function MessageThreads({ organizationId }: { organizationId: string }) {
	const t = useTranslations("PatientMessages.list");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.agenda.messages.list.infiniteQueryOptions(
			{ organizationId },
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	if (query.isPending) {
		return <SkeletonText lines={5} label={t("label")} />;
	}
	if (query.isError) {
		return (
			<Notice tone="error">
				{tCommon("loadFailed")}{" "}
				<Button intent="quiet" onPress={() => void query.refetch()}>
					{tCommon("retry")}
				</Button>
			</Notice>
		);
	}
	const items = query.data.pages.flatMap((page) => page.items);
	if (items.length === 0) {
		return <p className="max-w-[65ch] text-body text-ink">{t("empty")}</p>;
	}
	const when = (date: Date, timeZone: string) =>
		format.dateTime(date, {
			timeZone,
			day: "numeric",
			month: "long",
			hour: "2-digit",
			minute: "2-digit",
		});
	return (
		<div className="flex flex-col gap-6">
			<ul
				aria-label={t("label")}
				className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft"
			>
				{items.map((item) => (
					<li
						key={item.appointmentId}
						className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2"
					>
						<div className="flex min-w-0 flex-wrap items-center gap-x-3">
							<Link
								href={{
									pathname: "/pro/messages-patients/[id]",
									params: { id: item.appointmentId },
								}}
								className="link inline-flex min-h-11 items-center"
							>
								{t("thread", {
									patient:
										[item.patient.firstName, item.patient.lastName].filter(Boolean).join(" ") ||
										tCommon("patient"),
									date: when(item.startsAt, item.timeZone),
								})}
							</Link>
							{item.unread > 0 ? <Badge>{t("unread", { count: item.unread })}</Badge> : null}
							{item.closed ? <Badge>{t("closed")}</Badge> : null}
						</div>
						<span className="text-meta text-ink-muted">
							{t("last", { date: when(item.lastAt, item.timeZone) })}
						</span>
					</li>
				))}
			</ul>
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

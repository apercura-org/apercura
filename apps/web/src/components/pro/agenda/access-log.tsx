"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Notice,
	SkeletonText,
} from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useTRPC } from "~/trpc/client";

const KNOWN_PURPOSES = new Set(["agenda_list", "notify", "manage", "ics_feed", "decrypt_volume"]);

/** The practice's access log, newest first, page by page (owners only). */
export function AccessLog({ organizationId }: { organizationId: string }) {
	const t = useTranslations("Agenda.log");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.audit.list.infiniteQueryOptions(
			{ organizationId, limit: 50 },
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);

	if (query.isPending) {
		return <SkeletonText lines={6} label={t("title")} />;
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
	const pages = query.data.pages;
	const events = pages.flatMap((page) => page.events);
	const alert = pages[0]?.latestAlert;
	const when = (date: Date) => format.dateTime(date, { dateStyle: "medium", timeStyle: "short" });
	const who = (event: (typeof events)[number]) => {
		if (event.userId) return event.userName ?? t("actor.unknown");
		if (event.actor === "patient") return t("actor.patient");
		return t("actor.system");
	};

	return (
		<div className="flex flex-col gap-6">
			{alert ? (
				<Notice tone="error">
					{t("alert", { date: when(alert.createdAt), name: alert.userName ?? t("actor.unknown") })}
				</Notice>
			) : null}
			{events.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<div className="overflow-x-auto">
					{/* Names and reasons wrap anywhere, so the log fits beside the navigation. */}
					<DataTable className="[overflow-wrap:anywhere]">
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.when")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.who")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.what")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.why")}</DataTableHeaderCell>
							<DataTableHeaderCell align="end">{t("columns.records")}</DataTableHeaderCell>
						</DataTableHeader>
						<DataTableBody>
							{events.map((event) => (
								<DataTableRow key={event.id}>
									<DataTableCell className="whitespace-nowrap tabular">
										{when(event.createdAt)}
									</DataTableCell>
									<DataTableCell>
										<span className="flex flex-col">
											<span className="font-semibold">{who(event)}</span>
											{event.userEmail ? (
												<span className="text-meta text-ink-muted">{event.userEmail}</span>
											) : null}
										</span>
									</DataTableCell>
									<DataTableCell>
										{event.action === "decrypt" || event.action === "alert"
											? t(`action.${event.action}`)
											: t("action.unknown", { action: event.action })}
									</DataTableCell>
									<DataTableCell>
										{KNOWN_PURPOSES.has(event.purpose)
											? t(`purpose.${event.purpose as "agenda_list"}`)
											: t("purpose.unknown", { purpose: event.purpose })}
									</DataTableCell>
									<DataTableCell align="end" className="tabular">
										{event.action === "alert" ? "" : t("records", { count: event.records })}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				</div>
			)}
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

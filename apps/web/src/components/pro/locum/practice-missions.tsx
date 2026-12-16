"use client";

import {
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
} from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import { MissionBadge, PagedList, useLocumText } from "./locum-shared";

/** The practice's side: its missions, with the applications waiting for an answer. */
export function PracticeMissions({
	organizationId,
	labels,
	headingId,
}: {
	organizationId: string;
	labels: LocumLabels;
	headingId: string;
}) {
	const t = useTranslations("Locum.practice");
	const tCommon = useTranslations("Locum.common");
	const text = useLocumText(labels);
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.locum.missions.list.infiniteQueryOptions(
			{ organizationId },
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<PagedList query={query} label={t("heading")}>
			{items.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<DataTable stacked aria-labelledby={headingId}>
					<DataTableHeader>
						<DataTableHeaderCell>{t("columns.mission")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.dates")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.applications")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{items.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell>
									<Link
										href={{
											pathname: "/pro/remplacements/missions/[id]",
											params: { id: item.id },
										}}
										className="link"
									>
										{text.title(item)}
									</Link>
								</DataTableCell>
								<DataTableCell label={t("columns.dates")}>
									<span className="flex flex-col">
										<span>{text.period(item.startsOn, item.endsOn)}</span>
										<span className="text-meta text-ink-muted">
											{tCommon("days", { count: item.days })}
										</span>
									</span>
								</DataTableCell>
								<DataTableCell label={t("columns.status")}>
									<MissionBadge status={item.status} waiting={item.reopenable} />
								</DataTableCell>
								<DataTableCell label={t("columns.applications")} className="tabular">
									{t("pending", { count: item.pending })}
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			)}
		</PagedList>
	);
}

"use client";

import {
	Badge,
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
import { PagedList, useLocumText } from "./locum-shared";

/** The locum's applications and what became of them. */
export function MyApplications({ labels }: { labels: LocumLabels }) {
	const t = useTranslations("Locum.applications");
	const tCommon = useTranslations("Locum.common");
	const text = useLocumText(labels);
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.locum.applications.mine.infiniteQueryOptions(
			{},
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<PagedList query={query} label={t("caption")}>
			{items.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<DataTable stacked caption={t("caption")} captionHidden>
					<DataTableHeader>
						<DataTableHeaderCell>{t("columns.mission")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.dates")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{items.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell>
									<Link
										href={{
											pathname: "/pro/remplacements/missions/[id]",
											params: { id: item.missionId },
										}}
										className="link"
									>
										{text.title(item)}
									</Link>
								</DataTableCell>
								<DataTableCell label={t("columns.dates")}>
									{text.period(item.startsOn, item.endsOn)}
								</DataTableCell>
								<DataTableCell label={t("columns.status")}>
									<span className="flex flex-col items-start gap-1">
										<Badge>{tCommon(`applicationStatus.${item.status}`)}</Badge>
										{item.status === "rejected" && item.reason ? (
											<span className="text-meta text-ink-muted">
												{tCommon(`reason.${item.reason as "declined"}`)}
											</span>
										) : null}
										{item.status === "pending" && !item.termsCurrent ? (
											<span className="text-meta text-ink">{t("termsChanged")}</span>
										) : null}
										{item.conflicts.length > 0 ? (
											<span className="text-meta text-ink">
												{t("conflict", { dates: item.conflicts.map(text.shortDay).join(", ") })}
											</span>
										) : null}
									</span>
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			)}
		</PagedList>
	);
}

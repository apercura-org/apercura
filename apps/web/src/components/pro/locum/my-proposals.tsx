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
import { PagedList, ProposalState, useLocumText } from "./locum-shared";

/** The missions practices proposed to the person directly, answered or not. */
export function MyProposals({ labels, unlisted }: { labels: LocumLabels; unlisted: boolean }) {
	const t = useTranslations("Locum.proposals");
	const tList = useTranslations("Locum.applications");
	const tCommon = useTranslations("Locum.common");
	const text = useLocumText(labels);
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.locum.proposals.mine.infiniteQueryOptions(
			{},
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	return (
		<PagedList query={query} label={t("caption")}>
			{unlisted ? <p className="max-w-[65ch] text-body text-ink">{t("hidden")}</p> : null}
			{items.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<DataTable stacked caption={t("caption")} captionHidden>
					<DataTableHeader>
						<DataTableHeaderCell>{tList("columns.mission")}</DataTableHeaderCell>
						<DataTableHeaderCell>{tList("columns.dates")}</DataTableHeaderCell>
						<DataTableHeaderCell>{tList("columns.status")}</DataTableHeaderCell>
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
								<DataTableCell label={tList("columns.dates")}>
									<span className="flex flex-col">
										<span>{text.period(item.startsOn, item.endsOn)}</span>
										<span className="text-meta text-ink-muted">
											{tCommon("days", { count: item.days })}
										</span>
									</span>
								</DataTableCell>
								<DataTableCell label={tList("columns.status")}>
									<span className="flex flex-col items-start gap-1">
										<ProposalState status={item.status} reason={item.reason} />
										{item.status === "pending" ? (
											<span className="text-meta text-ink">
												{tCommon("answerBefore", {
													date: text.moment(item.expiresAt, item.timeZone),
												})}
											</span>
										) : null}
										{item.conflicts.length > 0 ? (
											<span className="text-meta text-ink">
												{tList("conflict", {
													dates: item.conflicts.map(text.shortDay).join(", "),
												})}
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

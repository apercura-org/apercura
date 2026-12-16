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
import { PagedList } from "../locum/locum-shared";
import { OpeningBadge, useOpeningText } from "./openings-shared";

/** The practice's openings, with the answers waiting for a decision. */
export function PracticeOpenings({
	organizationId,
	labels,
}: {
	organizationId: string;
	labels: LocumLabels;
}) {
	const t = useTranslations("Openings.practice");
	const text = useOpeningText(labels);
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.openings.ofPractice.list.infiniteQueryOptions(
			{ organizationId },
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
						<DataTableHeaderCell>{t("columns.opening")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.answers")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{items.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell>
									<Link
										href={{ pathname: "/pro/collaborations/[id]", params: { id: item.id } }}
										className="link"
									>
										{text.title(item)}
									</Link>
								</DataTableCell>
								<DataTableCell label={t("columns.status")}>
									<span className="flex flex-col items-start gap-1">
										<OpeningBadge status={item.status} />
										{item.status === "published" && item.expiresAt ? (
											<span className="text-meta text-ink-muted">
												{t("until", { date: text.date(item.expiresAt) })}
											</span>
										) : null}
										{item.status === "published" && item.isPublic ? (
											<span className="text-meta text-ink-muted">{t("public")}</span>
										) : null}
									</span>
								</DataTableCell>
								<DataTableCell label={t("columns.answers")} className="tabular">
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

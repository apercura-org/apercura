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
import { AnswerBadge, useOpeningText } from "./openings-shared";

/** The openings the person answered, and what became of it. */
export function MyAnswers({ labels }: { labels: LocumLabels }) {
	const t = useTranslations("Openings.answers");
	const text = useOpeningText(labels);
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.openings.answers.mine.infiniteQueryOptions(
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
						<DataTableHeaderCell>{t("columns.opening")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.answered")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{items.map((item) => (
							<DataTableRow key={item.id}>
								<DataTableCell>
									<Link
										href={{
											pathname: "/pro/collaborations/[id]",
											params: { id: item.openingId },
										}}
										className="link"
									>
										{text.title(item)}
									</Link>
								</DataTableCell>
								<DataTableCell label={t("columns.answered")}>
									{text.date(item.answeredAt)}
								</DataTableCell>
								<DataTableCell label={t("columns.status")}>
									<AnswerBadge status={item.status} />
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			)}
		</PagedList>
	);
}

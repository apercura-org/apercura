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
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { EngagementBadge, PagedList, useLocumText } from "./locum-shared";

type Item = inferRouterOutputs<AppRouter>["locum"]["engagements"]["mine"]["items"][number];

/** The locum's replacements: the confirmed ones first, then what is over or cancelled. */
export function MyEngagements({ labels }: { labels: LocumLabels }) {
	const t = useTranslations("Locum.engagements");
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.locum.engagements.mine.infiniteQueryOptions(
			{},
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	// The server lists the latest start first: the next replacement to come is read first here.
	const upcoming = items.filter((item) => item.status === "confirmed").reverse();
	const past = items.filter((item) => item.status !== "confirmed");
	return (
		<PagedList query={query} label={t("caption")}>
			{items.length === 0 ? (
				<p className="text-body text-ink">{t("none")}</p>
			) : (
				<div className="flex flex-col gap-8">
					{upcoming.length > 0 ? (
						<Group title={t("upcoming")} items={upcoming} labels={labels} />
					) : null}
					{past.length > 0 ? <Group title={t("past")} items={past} labels={labels} /> : null}
				</div>
			)}
		</PagedList>
	);
}

function Group({ title, items, labels }: { title: string; items: Item[]; labels: LocumLabels }) {
	const t = useTranslations("Locum.engagements");
	const text = useLocumText(labels);
	const id = useId();
	return (
		<section aria-labelledby={id} className="flex flex-col gap-3">
			<h3 id={id} className="type-subtitle text-ink">
				{title}
			</h3>
			<DataTable stacked aria-labelledby={id}>
				<DataTableHeader>
					<DataTableHeaderCell>{t("columns.replacement")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("columns.dates")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("columns.status")}</DataTableHeaderCell>
				</DataTableHeader>
				<DataTableBody>
					{items.map((item) => (
						<DataTableRow key={item.id}>
							<DataTableCell>
								<span className="flex flex-col">
									<Link
										href={{
											pathname: "/pro/remplacements/engagements/[id]",
											params: { id: item.id },
										}}
										className="link"
									>
										{text.title(item)}
									</Link>
									<span className="text-meta text-ink-muted">{item.replacedName}</span>
								</span>
							</DataTableCell>
							<DataTableCell label={t("columns.dates")}>
								{text.period(item.startsOn, item.endsOn)}
							</DataTableCell>
							<DataTableCell label={t("columns.status")}>
								<EngagementBadge status={item.status} />
							</DataTableCell>
						</DataTableRow>
					))}
				</DataTableBody>
			</DataTable>
		</section>
	);
}

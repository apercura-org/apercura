"use client";

import {
	Badge,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	Notice,
} from "@apercura/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import { PagedList, Rates, useLocumText } from "./locum-shared";

/** The missions that suit the person, each with the reason in words. */
export function ForYou({ labels, hasTown }: { labels: LocumLabels; hasTown: boolean }) {
	const t = useTranslations("Locum.forYou");
	const tSearch = useTranslations("Locum.search");
	const tCommon = useTranslations("Locum.common");
	const text = useLocumText(labels);
	const trpc = useTRPC();
	const query = useInfiniteQuery(
		trpc.locum.search.forYou.infiniteQueryOptions(
			{},
			{ getNextPageParam: (page) => page.nextCursor ?? undefined },
		),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];
	if (!hasTown) return <Notice>{t("noTown")}</Notice>;
	return (
		<PagedList query={query} label={t("caption")}>
			<p className="max-w-[65ch] text-meta text-ink-muted">
				{t("intro")}
				{items.some((item) => item.fittingDays === null) ? ` ${t("unmarked")}` : null}
			</p>
			{items.length === 0 ? (
				<p className="max-w-[65ch] text-body text-ink">{t("none")}</p>
			) : (
				<DataTable stacked caption={t("caption")} captionHidden>
					<DataTableHeader>
						<DataTableHeaderCell>{tSearch("columns.mission")}</DataTableHeaderCell>
						<DataTableHeaderCell>{tSearch("columns.dates")}</DataTableHeaderCell>
						<DataTableHeaderCell>{tSearch("columns.rate")}</DataTableHeaderCell>
						<DataTableHeaderCell>{t("why")}</DataTableHeaderCell>
					</DataTableHeader>
					<DataTableBody>
						{items.map((mission) => (
							<DataTableRow key={mission.id}>
								<DataTableCell>
									<span className="flex flex-col gap-1">
										<Link
											href={{
												pathname: "/pro/remplacements/missions/[id]",
												params: { id: mission.id },
											}}
											className="link"
										>
											{text.title(mission)}
										</Link>
										{mission.urgent || mission.application || mission.asked ? (
											<span className="flex flex-wrap gap-1.5">
												{mission.urgent ? <Badge>{tCommon("urgent")}</Badge> : null}
												{mission.asked ? <Badge tone="stamp">{t("asked")}</Badge> : null}
												{mission.application ? (
													<Badge>
														{tCommon(
															`applicationStatus.${mission.application as "pending" | "accepted"}`,
														)}
													</Badge>
												) : null}
											</span>
										) : null}
									</span>
								</DataTableCell>
								<DataTableCell label={tSearch("columns.dates")}>
									<span className="flex flex-col">
										<span>{text.period(mission.startsOn, mission.endsOn)}</span>
										<span className="text-meta text-ink-muted">
											{tCommon("days", { count: mission.days })}
										</span>
									</span>
								</DataTableCell>
								<DataTableCell label={tSearch("columns.rate")}>
									<Rates lines={text.rates(mission)} />
								</DataTableCell>
								<DataTableCell label={t("why")} className="tabular">
									{mission.fittingDays === null
										? t("reasonDistance", { km: mission.distanceKm })
										: t("reason", {
												km: mission.distanceKm,
												fit: mission.fittingDays,
												days: mission.days,
											})}
								</DataTableCell>
							</DataTableRow>
						))}
					</DataTableBody>
				</DataTable>
			)}
		</PagedList>
	);
}

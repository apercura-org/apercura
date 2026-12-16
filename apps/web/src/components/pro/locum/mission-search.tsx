"use client";

import {
	Badge,
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	DatePicker,
	Form,
	ListBoxItem,
	Select,
	TextField,
} from "@apercura/ui";
import type { CalendarDate } from "@internationalized/date";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { Link } from "~/i18n/navigation";
import type { LocumLabels } from "~/lib/locum-labels";
import { LOCUM_FIELDS } from "~/lib/locum-schema";
import { useTRPC } from "~/trpc/client";
import { PagedList, Rates, useLocumText } from "./locum-shared";
import { type Town, TownField } from "./town-field";
import { useFocusInvalid } from "./use-focus-invalid";

/** A whole number within bounds, null when empty, undefined when wrong. */
function within(text: string, min: number, max: number): number | null | undefined {
	const value = text.trim();
	if (value === "") return null;
	const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
	return number >= min && number <= max ? number : undefined;
}

/** Every open mission of the person's profession, from their base or another town. */
export function MissionSearch({
	labels,
	base,
	radiusKm,
}: {
	labels: LocumLabels;
	/** The profile's town and radius: what the search starts from. */
	base: Town | null;
	radiusKm: number;
}) {
	const t = useTranslations("Locum.search");
	const tCommon = useTranslations("Locum.common");
	const text = useLocumText(labels);
	const trpc = useTRPC();
	const { form, focusInvalid } = useFocusInvalid();
	const [sort, setSort] = useState<"distance" | "start">(base ? "distance" : "start");
	const [town, setTown] = useState<{ town: Town | null; text: string }>({ town: base, text: "" });
	const [radius, setRadius] = useState(base ? String(radiusKm) : "");
	const [from, setFrom] = useState<CalendarDate | null>(null);
	const [to, setTo] = useState<CalendarDate | null>(null);
	const [retrocession, setRetrocession] = useState("");
	const [daily, setDaily] = useState("");
	const [submitted, setSubmitted] = useState(false);

	const values = {
		radiusKm: within(radius, LOCUM_FIELDS.radiusMin, LOCUM_FIELDS.radiusMax),
		minRetrocession: within(retrocession, 0, 100),
		minDaily: within(daily, 0, LOCUM_FIELDS.dailyMinimum),
	};
	const wrongTown = town.town === null && town.text !== "";
	const wrongDates = from !== null && to !== null && to.compare(from) < 0;
	const [applied, setApplied] = useState({
		sort,
		placeId: base?.id ?? null,
		radiusKm: base ? (radiusKm as number | null) : null,
		from: null as string | null,
		to: null as string | null,
		minRetrocession: null as number | null,
		minDailyCents: null as number | null,
	});
	const query = useInfiniteQuery(
		trpc.locum.search.list.infiniteQueryOptions(applied, {
			getNextPageParam: (page) => page.nextCursor ?? undefined,
		}),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		const { minDaily } = values;
		if (
			wrongTown ||
			wrongDates ||
			values.radiusKm === undefined ||
			values.minRetrocession === undefined ||
			minDaily === undefined
		) {
			focusInvalid();
			return;
		}
		setApplied({
			sort,
			placeId: town.town?.id ?? null,
			radiusKm: values.radiusKm,
			from: from?.toString() ?? null,
			to: to?.toString() ?? null,
			minRetrocession: values.minRetrocession,
			minDailyCents: minDaily === null ? null : minDaily * 100,
		});
	};

	return (
		<div className="flex flex-col gap-8">
			<div ref={form}>
				<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
					<p className="max-w-[65ch] text-meta text-ink-muted">{t("hint")}</p>
					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						<TownField
							label={t("town")}
							errorMessage={t("townInvalid")}
							isInvalid={submitted && wrongTown}
							initial={base}
							onChange={setTown}
						/>
						<TextField
							label={t("radius")}
							value={radius}
							onChange={setRadius}
							inputMode="numeric"
							maxLength={3}
							isInvalid={submitted && values.radiusKm === undefined}
							errorMessage={t("radiusInvalid", {
								min: LOCUM_FIELDS.radiusMin,
								max: LOCUM_FIELDS.radiusMax,
							})}
						/>
						<Select
							label={t("sort")}
							selectedKey={sort}
							onSelectionChange={(key) => key !== null && setSort(key as "distance" | "start")}
						>
							<ListBoxItem id="distance">{t("sortDistance")}</ListBoxItem>
							<ListBoxItem id="start">{t("sortStart")}</ListBoxItem>
						</Select>
						<DatePicker label={t("from")} value={from} onChange={setFrom} />
						<DatePicker
							label={t("to")}
							value={to}
							onChange={setTo}
							isInvalid={submitted && wrongDates}
							errorMessage={t("datesInvalid")}
						/>
						<TextField
							label={t("minRetrocession")}
							value={retrocession}
							onChange={setRetrocession}
							inputMode="numeric"
							maxLength={3}
							isInvalid={submitted && values.minRetrocession === undefined}
							errorMessage={t("minRetrocessionInvalid")}
						/>
						<TextField
							label={t("minDaily")}
							value={daily}
							onChange={setDaily}
							inputMode="numeric"
							maxLength={5}
							isInvalid={submitted && values.minDaily === undefined}
							errorMessage={t("minDailyInvalid", { max: LOCUM_FIELDS.dailyMinimum })}
						/>
					</div>
					<div>
						<Button intent="ink" type="submit" isPending={query.isFetching && !query.isPending}>
							{t("submit")}
						</Button>
					</div>
				</Form>
			</div>
			<PagedList query={query} label={t("loading")}>
				<p aria-live="polite" className="text-meta text-ink-muted">
					{items.length === 0
						? t("none")
						: query.hasNextPage
							? t("shownMore", { count: items.length })
							: t("shown", { count: items.length })}
				</p>
				{items.length > 0 ? (
					<DataTable stacked caption={t("caption")} captionHidden>
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.mission")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.dates")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.rate")}</DataTableHeaderCell>
							<DataTableHeaderCell align="end">{t("columns.distance")}</DataTableHeaderCell>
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
											{mission.urgent || mission.application || mission.refusal ? (
												<span className="flex flex-wrap gap-1.5">
													{mission.urgent ? <Badge>{tCommon("urgent")}</Badge> : null}
													{mission.application ? (
														<Badge>
															{tCommon(
																`applicationStatus.${mission.application as "pending" | "accepted"}`,
															)}
														</Badge>
													) : null}
													{mission.refusal ? (
														<Badge>{t(`refusal.${mission.refusal}`)}</Badge>
													) : null}
												</span>
											) : null}
										</span>
									</DataTableCell>
									<DataTableCell label={t("columns.dates")}>
										<span className="flex flex-col">
											<span>{text.period(mission.startsOn, mission.endsOn)}</span>
											<span className="text-meta text-ink-muted">
												{tCommon("days", { count: mission.days })}
											</span>
										</span>
									</DataTableCell>
									<DataTableCell label={t("columns.rate")}>
										<Rates lines={text.rates(mission)} />
									</DataTableCell>
									<DataTableCell
										label={t("columns.distance")}
										className="whitespace-nowrap tabular md:text-end"
									>
										{mission.distanceKm === null
											? t("noDistance")
											: t("km", { km: mission.distanceKm })}
									</DataTableCell>
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				) : null}
			</PagedList>
		</div>
	);
}

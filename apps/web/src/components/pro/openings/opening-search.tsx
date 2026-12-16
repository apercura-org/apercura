"use client";

import type { LocumProfession } from "@apercura/core/locum";
import { OPENING_KINDS, type OpeningKind } from "@apercura/core/openings";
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
import { OPENING_FIELDS } from "~/lib/openings-schema";
import { useTRPC } from "~/trpc/client";
import { PagedList } from "../locum/locum-shared";
import { type Town, TownField } from "../locum/town-field";
import { useFocusInvalid } from "../locum/use-focus-invalid";
import { AnswerBadge, useOpeningText } from "./openings-shared";

const ALL = "all";

/** One of the five professions, named on the server. */
export interface ProfessionOption {
	code: LocumProfession;
	label: string;
}

/** The radius typed: null when empty, undefined when it is not a whole number within bounds. */
function radiusOf(text: string): number | null | undefined {
	const value = text.trim();
	if (value === "") return null;
	const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
	return number >= OPENING_FIELDS.radiusMin && number <= OPENING_FIELDS.radiusMax
		? number
		: undefined;
}

/** The openings on show, the reader's own profession first. Their order is said above them. */
export function OpeningSearch({
	labels,
	professions,
	professionCode,
}: {
	labels: LocumLabels;
	professions: readonly ProfessionOption[];
	/** The reader's own: what the list starts with. */
	professionCode: string;
}) {
	const t = useTranslations("Openings.search");
	const tCommon = useTranslations("Openings.common");
	const text = useOpeningText(labels);
	const trpc = useTRPC();
	const { form, focusInvalid } = useFocusInvalid();
	const [profession, setProfession] = useState(professionCode);
	const [kind, setKind] = useState<OpeningKind | typeof ALL>(ALL);
	const [town, setTown] = useState<{ town: Town | null; text: string }>({ town: null, text: "" });
	const [radius, setRadius] = useState("");
	const [by, setBy] = useState<CalendarDate | null>(null);
	const [sort, setSort] = useState<"distance" | "date">("date");
	const [submitted, setSubmitted] = useState(false);

	const radiusKm = radiusOf(radius);
	// A distance, to filter or to sort by, is one from a town.
	const needsTown = town.town === null && (sort === "distance" || radius.trim() !== "");
	const wrongTown = town.town === null && (town.text !== "" || needsTown);
	const [applied, setApplied] = useState({
		sort: "date" as "distance" | "date",
		professionCode: professionCode as LocumProfession | null,
		kind: null as OpeningKind | null,
		placeId: null as number | null,
		radiusKm: null as number | null,
		availableBy: null as string | null,
	});
	const query = useInfiniteQuery(
		trpc.openings.list.infiniteQueryOptions(applied, {
			getNextPageParam: (page) => page.nextCursor ?? undefined,
		}),
	);
	const items = query.data?.pages.flatMap((page) => page.items) ?? [];

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (wrongTown || radiusKm === undefined) {
			focusInvalid();
			return;
		}
		setApplied({
			sort,
			professionCode: profession === ALL ? null : (profession as LocumProfession),
			kind: kind === ALL ? null : kind,
			placeId: town.town?.id ?? null,
			radiusKm,
			availableBy: by?.toString() ?? null,
		});
	};

	return (
		<div className="flex flex-col gap-8">
			<div ref={form}>
				<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						<Select
							label={t("profession")}
							selectedKey={profession}
							onSelectionChange={(key) => key !== null && setProfession(String(key))}
						>
							{[
								...professions.map(({ code, label }) => (
									<ListBoxItem key={code} id={code}>
										{label}
									</ListBoxItem>
								)),
								<ListBoxItem key={ALL} id={ALL}>
									{t("allProfessions")}
								</ListBoxItem>,
							]}
						</Select>
						<Select
							label={t("kind")}
							selectedKey={kind}
							onSelectionChange={(key) => key !== null && setKind(key as OpeningKind)}
						>
							{[
								<ListBoxItem key={ALL} id={ALL}>
									{t("allKinds")}
								</ListBoxItem>,
								...OPENING_KINDS.map((item) => (
									<ListBoxItem key={item} id={item}>
										{tCommon(`kind.${item}`)}
									</ListBoxItem>
								)),
							]}
						</Select>
						<DatePicker label={t("by")} value={by} onChange={setBy} />
						<TownField
							source="openings"
							label={t("town")}
							errorMessage={needsTown && town.text === "" ? t("townRequired") : t("townInvalid")}
							isInvalid={submitted && wrongTown}
							initial={null}
							onChange={setTown}
						/>
						<TextField
							label={t("radius")}
							value={radius}
							onChange={setRadius}
							inputMode="numeric"
							maxLength={3}
							isInvalid={submitted && radiusKm === undefined}
							errorMessage={t("radiusInvalid", {
								min: OPENING_FIELDS.radiusMin,
								max: OPENING_FIELDS.radiusMax,
							})}
						/>
						<Select
							label={t("sort")}
							selectedKey={sort}
							onSelectionChange={(key) => key !== null && setSort(key as "distance" | "date")}
						>
							<ListBoxItem id="date">{t("sortDate")}</ListBoxItem>
							<ListBoxItem id="distance">{t("sortDistance")}</ListBoxItem>
						</Select>
					</div>
					<div>
						<Button intent="ink" type="submit" isPending={query.isFetching && !query.isPending}>
							{t("submit")}
						</Button>
					</div>
				</Form>
			</div>
			<PagedList query={query} label={t("caption")}>
				<div className="flex flex-col gap-1 text-meta text-ink-muted">
					<p aria-live="polite">
						{items.length === 0
							? t("none")
							: query.hasNextPage
								? t("shownMore", { count: items.length })
								: t("shown", { count: items.length })}
					</p>
					{/* What decides the order, and that nothing else does. */}
					<p className="max-w-[65ch]">
						{applied.sort === "distance" ? t("orderDistance") : t("orderDate")}
					</p>
				</div>
				{items.length > 0 ? (
					<DataTable stacked caption={t("caption")} captionHidden>
						<DataTableHeader>
							<DataTableHeaderCell>{t("columns.opening")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.available")}</DataTableHeaderCell>
							<DataTableHeaderCell>{t("columns.published")}</DataTableHeaderCell>
							{applied.placeId === null ? null : (
								<DataTableHeaderCell align="end">{t("columns.distance")}</DataTableHeaderCell>
							)}
						</DataTableHeader>
						<DataTableBody>
							{items.map((item) => (
								<DataTableRow key={item.id}>
									<DataTableCell>
										<span className="flex flex-col items-start gap-1">
											<Link
												href={{ pathname: "/pro/collaborations/[id]", params: { id: item.id } }}
												className="link"
											>
												{text.title(item)}
											</Link>
											{item.answer ? (
												<AnswerBadge status={item.answer} />
											) : item.refusal ? (
												<Badge>{t(`refusal.${item.refusal}`)}</Badge>
											) : null}
										</span>
									</DataTableCell>
									<DataTableCell label={t("columns.available")}>
										<span className="flex flex-col">
											<span>{text.available(item.available)}</span>
											{item.daysPerWeek === null ? null : (
												<span className="text-meta text-ink-muted">
													{text.days(item.daysPerWeek)}
												</span>
											)}
										</span>
									</DataTableCell>
									<DataTableCell label={t("columns.published")}>
										{text.date(item.publishedAt)}
									</DataTableCell>
									{applied.placeId === null ? null : (
										<DataTableCell
											label={t("columns.distance")}
											className="whitespace-nowrap tabular md:text-end"
										>
											{item.distanceKm === null
												? t("noDistance")
												: t("km", { km: item.distanceKm })}
										</DataTableCell>
									)}
								</DataTableRow>
							))}
						</DataTableBody>
					</DataTable>
				) : null}
			</PagedList>
		</div>
	);
}

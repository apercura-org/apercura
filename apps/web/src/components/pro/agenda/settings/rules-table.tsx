"use client";

import {
	Button,
	DataTable,
	DataTableBody,
	DataTableCell,
	DataTableHeader,
	DataTableHeaderCell,
	DataTableRow,
	TimeField,
} from "@apercura/ui";
import type { Time } from "@internationalized/date";
import { useTranslations } from "next-intl";
import { WEEKDAYS, WORKDAYS } from "./settings-shared";
import { textOf } from "./time-values";

/** One opening range of a weekday, as edited. */
export interface Range {
	key: number;
	from: Time | null;
	to: Time | null;
	typeIds: string[];
	validFrom: string | null;
	validUntil: string | null;
}

/**
 * The week's hours as a table, one row per weekday: the day, then its ranges (from, to, remove)
 * or "closed", and under them its actions (add a range, copy it to the other weekdays). Below 768 px each
 * row stacks, so a phone never scrolls sideways.
 */
export function RulesTable({
	days,
	dayName,
	dayInText,
	invalidDay,
	onRangeChange,
	onAdd,
	onRemove,
	onCopy,
}: {
	days: Record<number, Range[]>;
	dayName: (weekday: number) => string;
	/** The day's name inside a sentence ("le samedi"). */
	dayInText: (weekday: number) => string;
	invalidDay: (weekday: number) => boolean;
	onRangeChange: (weekday: number, key: number, patch: Partial<Range>) => void;
	onAdd: (weekday: number) => void;
	onRemove: (weekday: number, key: number) => void;
	onCopy: (weekday: number) => void;
}) {
	const t = useTranslations("Agenda.settings.rules");
	return (
		<div className="overflow-x-auto">
			<DataTable stacked>
				<DataTableHeader>
					<DataTableHeaderCell>{t("columns.day")}</DataTableHeaderCell>
					<DataTableHeaderCell>{t("columns.ranges")}</DataTableHeaderCell>
				</DataTableHeader>
				<DataTableBody>
					{WEEKDAYS.map((weekday) => {
						const ranges = days[weekday] ?? [];
						const day = dayName(weekday);
						const inText = dayInText(weekday);
						const invalid = invalidDay(weekday);
						// The column says what the fields are: each is named for screen readers only.
						const timeLabel = (index: number, edge: string) =>
							`${t("rangeLabel", { day, n: index + 1 })}, ${edge}`;
						return (
							<DataTableRow key={weekday}>
								<DataTableCell rowHeader className="font-semibold whitespace-nowrap">
									{day}
								</DataTableCell>
								<DataTableCell>
									{ranges.length === 0 ? (
										<span className="text-meta text-ink-muted">{t("closed")}</span>
									) : (
										<ul className="flex flex-col gap-3">
											{ranges.map((range, index) => (
												<li key={range.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
													<TimeField
														label={timeLabel(index, t("from"))}
														isLabelHidden
														value={range.from}
														onChange={(value) => onRangeChange(weekday, range.key, { from: value })}
														hourCycle={24}
														isInvalid={invalid}
														className="w-32"
													/>
													<span aria-hidden="true" className="text-ink-muted">
														–
													</span>
													<TimeField
														label={timeLabel(index, t("to"))}
														isLabelHidden
														value={range.to}
														onChange={(value) => onRangeChange(weekday, range.key, { to: value })}
														hourCycle={24}
														isInvalid={invalid}
														className="w-32"
													/>
													<Button
														intent="quiet"
														aria-label={t("removeRange", {
															day: inText,
															from: textOf(range.from) ?? "",
															to: textOf(range.to) ?? "",
														})}
														onPress={() => onRemove(weekday, range.key)}
													>
														{t("remove")}
													</Button>
												</li>
											))}
										</ul>
									)}
									<span className="-ms-3 mt-1 flex flex-wrap gap-x-1">
										<Button
											intent="quiet"
											className="whitespace-nowrap"
											aria-label={t("addFor", { day: inText })}
											onPress={() => onAdd(weekday)}
										>
											{t("add")}
										</Button>
										{(WORKDAYS as readonly number[]).includes(weekday) && ranges.length > 0 ? (
											<Button
												intent="quiet"
												aria-label={t("copyFor", { day: inText })}
												onPress={() => onCopy(weekday)}
											>
												{t("copy")}
											</Button>
										) : null}
									</span>
								</DataTableCell>
							</DataTableRow>
						);
					})}
				</DataTableBody>
			</DataTable>
		</div>
	);
}

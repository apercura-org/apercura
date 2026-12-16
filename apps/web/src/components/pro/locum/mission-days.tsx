"use client";

import {
	DAY_PARTS,
	type DayPart,
	daysOfPeriod,
	type LocumDay,
	MAX_MISSION_DAYS,
	sortDays,
} from "@apercura/core/locum";
import type { IsoWeekday } from "@apercura/core/time";
import {
	Button,
	Checkbox,
	DatePicker,
	FieldError,
	ListBoxItem,
	Notice,
	Radio,
	RadioGroup,
	Select,
} from "@apercura/ui";
import { type CalendarDate, today } from "@internationalized/date";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import type { useLocumText } from "./locum-shared";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly IsoWeekday[];
/** A Monday, to name the weekdays in the page's language. */
const MONDAY = "2024-01-01";

/**
 * The days of a mission: a period, its weekdays and the half-days fill the list at once, then
 * each day is adjusted or taken out. The list is what is saved: precise dates, never a period.
 */
export function MissionDaysField({
	days,
	onChange,
	text,
	error,
}: {
	days: readonly LocumDay[];
	onChange: (days: LocumDay[]) => void;
	text: ReturnType<typeof useLocumText>;
	error: string | null;
}) {
	const t = useTranslations("Locum.form.days");
	const format = useFormatter();
	const errorId = useId();
	const first = useMemo(() => today("Europe/Paris"), []);
	const [from, setFrom] = useState<CalendarDate | null>(null);
	const [to, setTo] = useState<CalendarDate | null>(null);
	const [weekdays, setWeekdays] = useState<readonly IsoWeekday[]>([1, 2, 3, 4, 5]);
	const [part, setPart] = useState<DayPart>("full");
	const [problem, setProblem] = useState<string | null>(null);

	const add = () => {
		const until = to ?? from;
		if (!from || !until || until.compare(from) < 0) {
			setProblem(t("periodInvalid"));
			return;
		}
		const found = daysOfPeriod({ from: from.toString(), to: until.toString(), weekdays, part });
		if (found.length === 0) {
			setProblem(t("noneFound"));
			return;
		}
		const added = new Map(days.map((day) => [day.date, day]));
		for (const day of found) added.set(day.date, day);
		if (added.size > MAX_MISSION_DAYS) {
			setProblem(t("tooMany", { count: MAX_MISSION_DAYS }));
			return;
		}
		setProblem(null);
		onChange(sortDays([...added.values()]));
	};

	const weekdayName = (weekday: IsoWeekday) => {
		const monday = parseIsoDate(MONDAY);
		return monday
			? format.dateTime(noonOf(monday.add({ days: weekday - 1 })), {
					timeZone: "UTC",
					weekday: "long",
				})
			: "";
	};

	return (
		<div className="flex flex-col gap-6">
			<div className="flex flex-col gap-4">
				<div className="flex flex-wrap gap-4">
					<DatePicker label={t("from")} value={from} onChange={setFrom} minValue={first} />
					<DatePicker label={t("to")} value={to} onChange={setTo} minValue={from ?? first} />
				</div>
				<fieldset className="flex flex-col gap-2">
					<legend className="text-meta font-semibold text-ink">{t("weekdays")}</legend>
					<div className="flex flex-wrap gap-x-5 gap-y-1">
						{WEEKDAYS.map((weekday) => (
							<Checkbox
								key={weekday}
								isSelected={weekdays.includes(weekday)}
								onChange={(selected) =>
									setWeekdays((chosen) =>
										selected ? [...chosen, weekday] : chosen.filter((item) => item !== weekday),
									)
								}
							>
								{weekdayName(weekday)}
							</Checkbox>
						))}
					</div>
				</fieldset>
				<RadioGroup
					label={t("part")}
					value={part}
					onChange={(value) => setPart(value as DayPart)}
					orientation="horizontal"
				>
					{DAY_PARTS.map((item) => (
						<Radio key={item} value={item}>
							{text.part(item)}
						</Radio>
					))}
				</RadioGroup>
				<div>
					<Button intent="ink" onPress={add}>
						{t("add")}
					</Button>
				</div>
				<div aria-live="polite">
					{problem ? (
						<Notice tone="error" role="none">
							{problem}
						</Notice>
					) : null}
				</div>
			</div>

			{/* Reached by the focus when the list is empty or refused: the error names what to do. */}
			<fieldset
				aria-describedby={error ? errorId : undefined}
				data-invalid={error ? "" : undefined}
				tabIndex={-1}
				className="flex flex-col gap-2 outline-none"
			>
				<legend className="text-meta font-semibold text-ink">
					{t("chosen", { count: days.length })}
				</legend>
				<FieldError id={errorId}>{error}</FieldError>
				{days.length === 0 ? (
					<p className="text-meta text-ink-muted">{t("empty")}</p>
				) : (
					<ul className="grid gap-x-8 gap-y-2 lg:grid-cols-2">
						{days.map((day) => {
							const name = text.day(day.date);
							return (
								<li key={day.date} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
									<Select
										label={name}
										selectedKey={day.part}
										onSelectionChange={(key) =>
											key !== null &&
											onChange(
												days.map((item) =>
													item.date === day.date ? { ...item, part: key as DayPart } : item,
												),
											)
										}
									>
										{DAY_PARTS.map((item) => (
											<ListBoxItem key={item} id={item}>
												{text.part(item)}
											</ListBoxItem>
										))}
									</Select>
									<Button
										intent="quiet"
										aria-label={t("removeDay", { day: name })}
										onPress={() => onChange(days.filter((item) => item.date !== day.date))}
									>
										{t("remove")}
									</Button>
								</li>
							);
						})}
					</ul>
				)}
			</fieldset>
		</div>
	);
}

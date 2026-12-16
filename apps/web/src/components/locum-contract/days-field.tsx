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
import { buttonClass, CloseIcon, FieldError } from "@apercura/ui";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { SelectBox, TextBox } from "./fields";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly IsoWeekday[];
const noon = (date: string) => new Date(`${date}T12:00:00Z`);

/**
 * The exact days of a replacement: a period and its weekdays fill the list at once, then each day
 * is adjusted or taken out. The contract prints the list, never a period.
 */
export function DaysField({
	days,
	onChange,
	error,
}: {
	days: readonly LocumDay[];
	onChange: (days: LocumDay[]) => void;
	error?: string;
}) {
	const t = useTranslations("LocumContract.days");
	const format = useFormatter();
	const id = useId();
	const [from, setFrom] = useState("");
	const [to, setTo] = useState("");
	const [weekdays, setWeekdays] = useState<readonly IsoWeekday[]>([1, 2, 3, 4, 5]);
	const [part, setPart] = useState<DayPart>("full");
	const [problem, setProblem] = useState<string>();
	const addButton = useRef<HTMLButtonElement>(null);
	const parts = DAY_PARTS.map((value) => ({ value, label: t(`part.${value}`) }));

	const add = () => {
		const until = to || from;
		if (!from || until < from) return setProblem(t("periodInvalid"));
		const found = daysOfPeriod({ from, to: until, weekdays, part });
		if (found.length === 0) return setProblem(t("noneFound"));
		const added = new Map(days.map((day) => [day.date, day]));
		for (const day of found) added.set(day.date, day);
		if (added.size > MAX_MISSION_DAYS) {
			return setProblem(t("tooMany", { count: MAX_MISSION_DAYS }));
		}
		setProblem(undefined);
		onChange(sortDays([...added.values()]));
	};
	const longDate = (date: string) =>
		format.dateTime(noon(date), {
			timeZone: "UTC",
			weekday: "long",
			day: "numeric",
			month: "long",
			year: "numeric",
		});

	return (
		<div className="flex flex-col gap-6">
			<div className="flex flex-wrap gap-4">
				<TextBox
					id={`${id}-from`}
					label={t("from")}
					type="date"
					className="w-48"
					value={from}
					onChange={setFrom}
				/>
				<TextBox
					id={`${id}-to`}
					label={t("to")}
					type="date"
					className="w-48"
					value={to}
					onChange={setTo}
				/>
				<SelectBox
					id={`${id}-part`}
					label={t("partLabel")}
					className="w-48"
					value={part}
					options={parts}
					onChange={setPart}
				/>
			</div>
			<fieldset className="flex min-w-0 flex-col gap-2">
				<legend className="mb-2 text-meta font-semibold text-ink">{t("weekdays")}</legend>
				<div className="flex flex-wrap gap-x-5">
					{WEEKDAYS.map((weekday) => (
						<label
							key={weekday}
							className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-ink"
						>
							<input
								type="checkbox"
								checked={weekdays.includes(weekday)}
								onChange={(event) =>
									setWeekdays(
										event.target.checked
											? [...weekdays, weekday]
											: weekdays.filter((other) => other !== weekday),
									)
								}
								className="size-5 accent-stamp"
							/>
							{/* 2024 starts on a Monday. */}
							{format.dateTime(noon(`2024-01-0${weekday}`), { timeZone: "UTC", weekday: "long" })}
						</label>
					))}
				</div>
			</fieldset>
			<div className="flex flex-col gap-2">
				<button
					ref={addButton}
					type="button"
					className={`${buttonClass("ink")} w-fit`}
					onClick={add}
					aria-invalid={problem || (error && days.length === 0) ? true : undefined}
					aria-describedby={`${id}-problem`}
				>
					{t("add")}
				</button>
				<div id={`${id}-problem`} aria-live="polite">
					<FieldError>{problem ?? (days.length === 0 ? error : undefined)}</FieldError>
				</div>
			</div>
			{days.length > 0 ? (
				<div className="flex flex-col gap-3">
					<p className="text-meta font-semibold text-ink" aria-live="polite">
						{t("count", { count: days.length })}
					</p>
					<ul className="flex max-w-xl flex-col divide-y divide-rule-soft">
						{days.map((day) => {
							const date = longDate(day.date);
							return (
								<li key={day.date} className="flex items-center gap-3 py-2">
									<span className="min-w-0 grow text-body text-ink">{date}</span>
									<select
										aria-label={t("partOf", { date })}
										className="input w-32 shrink-0 sm:w-40"
										value={day.part}
										onChange={(event) =>
											onChange(
												days.map((other) =>
													other.date === day.date
														? { ...other, part: event.target.value as DayPart }
														: other,
												),
											)
										}
									>
										{parts.map((option) => (
											<option key={option.value} value={option.value}>
												{option.label}
											</option>
										))}
									</select>
									<button
										type="button"
										className={buttonClass("quiet", "icon")}
										aria-label={t("remove", { date })}
										onClick={() => {
											onChange(days.filter((other) => other.date !== day.date));
											addButton.current?.focus();
										}}
									>
										<CloseIcon className="size-5" />
									</button>
								</li>
							);
						})}
					</ul>
				</div>
			) : null}
		</div>
	);
}

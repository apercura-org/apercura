"use client";

import type { IsoWeekday } from "@apercura/core/time";
import { Checkbox, FieldError } from "@apercura/ui";
import { CalendarDate } from "@internationalized/date";
import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";
import { noonOf } from "~/lib/agenda-time";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly IsoWeekday[];
/** A Monday, to name the weekdays in the page's language. */
const MONDAY = new CalendarDate(2024, 1, 1);

/** The weekdays of a period, Monday first. */
export function WeekdaysField({
	value,
	onChange,
	error = null,
}: {
	value: readonly IsoWeekday[];
	onChange: (weekdays: IsoWeekday[]) => void;
	error?: string | null;
}) {
	const t = useTranslations("Locum.form.days");
	const format = useFormatter();
	const errorId = useId();
	return (
		<fieldset
			aria-describedby={error ? errorId : undefined}
			data-invalid={error ? "" : undefined}
			tabIndex={-1}
			className="flex flex-col gap-2 outline-none"
		>
			<legend className="text-meta font-semibold text-ink">{t("weekdays")}</legend>
			<div className="flex flex-wrap gap-x-5 gap-y-1">
				{WEEKDAYS.map((weekday) => (
					<Checkbox
						key={weekday}
						isSelected={value.includes(weekday)}
						onChange={(selected) =>
							onChange(selected ? [...value, weekday] : value.filter((item) => item !== weekday))
						}
					>
						{format.dateTime(noonOf(MONDAY.add({ days: weekday - 1 })), {
							timeZone: "UTC",
							weekday: "long",
						})}
					</Checkbox>
				))}
			</div>
			<FieldError id={errorId}>{error}</FieldError>
		</fieldset>
	);
}

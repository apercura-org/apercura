"use client";

import type { LocumDay } from "@apercura/core/locum";
import { useTranslations } from "next-intl";
import { useLocumText } from "./locum-shared";

/** The days worked before a cancellation, each with what was worked of it. */
export function DayList({ days }: { days: readonly LocumDay[] }) {
	const t = useTranslations("Locum.corrections.workedDays");
	const text = useLocumText({});
	if (days.length === 0) return <p className="text-body text-ink">{t("none")}</p>;
	return (
		<ul className="flex flex-col gap-1 text-body text-ink">
			{days.map((day) => (
				<li key={day.date}>{t("day", { day: text.day(day.date), part: text.part(day.part) })}</li>
			))}
		</ul>
	);
}

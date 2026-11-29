"use client";

import { Button } from "@apercura/ui";
import { parseTime } from "@internationalized/date";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { capitalisesWeekdays } from "~/i18n/locales";
import { hhmm } from "~/lib/agenda-time";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda-shared";
import { type Range, RulesTable } from "./rules-table";
import { type CalendarEditorProps, WEEKDAYS, WORKDAYS } from "./settings-shared";
import { minutesOfTime, textOf, timeOf } from "./time-values";

/**
 * The weekly opening hours, day by day, several ranges a day: edited here, checked (each range
 * ends after it starts and overlaps no other), then saved all at once.
 */
export function RulesEditor({ organizationId, calendar, onChanged }: CalendarEditorProps) {
	const t = useTranslations("Agenda.settings.rules");
	const tCommon = useTranslations("Agenda.common");
	const trpc = useTRPC();
	const save = useMutation(trpc.calendar.replaceRules.mutationOptions());
	const keys = useRef(0);
	const nextKey = () => {
		keys.current += 1;
		return keys.current;
	};
	const [days, setDays] = useState<Record<number, Range[]>>(() => {
		const initial: Record<number, Range[]> = {};
		for (const weekday of WEEKDAYS) initial[weekday] = [];
		for (const rule of [...calendar.rules].sort((a, b) => a.startTime.localeCompare(b.startTime))) {
			initial[rule.weekday]?.push({
				key: nextKey(),
				from: timeOf(rule.startTime),
				to: timeOf(rule.endTime),
				typeIds: rule.typeIds,
				validFrom: rule.validFrom,
				validUntil: rule.validUntil,
			});
		}
		return initial;
	});
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const locale = useLocale();
	const dayName = (weekday: number) => t(`days.${weekday}` as "days.1");
	// Weekdays keep their capital in the middle of a sentence in English and German only.
	const dayInText = (weekday: number) =>
		capitalisesWeekdays(locale) ? dayName(weekday) : dayName(weekday).toLocaleLowerCase(locale);

	const invalidDay = (weekday: number) => {
		const ranges = (days[weekday] ?? [])
			.map((range) => [minutesOfTime(range.from), minutesOfTime(range.to)] as const)
			.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
		return ranges.some(([from, to], index) => {
			if (from === null || to === null || to <= from) return true;
			const previous = ranges[index - 1];
			return previous ? (previous[1] ?? 0) > from : false;
		});
	};

	const setRange = (weekday: number, key: number, patch: Partial<Range>) =>
		setDays((current) => ({
			...current,
			[weekday]: (current[weekday] ?? []).map((range) =>
				range.key === key ? { ...range, ...patch } : range,
			),
		}));

	const template = (ranges: [string, string][]) => {
		setResult(null);
		setDays(() => {
			const next: Record<number, Range[]> = {};
			for (const weekday of WEEKDAYS) {
				next[weekday] = (WORKDAYS as readonly number[]).includes(weekday)
					? ranges.map(([from, to]) => ({
							key: nextKey(),
							from: timeOf(from),
							to: timeOf(to),
							typeIds: [],
							validFrom: null,
							validUntil: null,
						}))
					: [];
			}
			return next;
		});
	};

	const copyToWorkdays = (source: number) => {
		setDays((current) => {
			const next = { ...current };
			for (const weekday of WORKDAYS) {
				if (weekday === source) continue;
				next[weekday] = (current[source] ?? []).map((range) => ({ ...range, key: nextKey() }));
			}
			return next;
		});
		setResult({ tone: "success", text: t("copied", { day: dayName(source) }) });
	};

	/** A new range on a day: an hour after its last one ends (else at 9:00), three hours long. */
	const addRange = (weekday: number) =>
		setDays((current) => {
			const existing = current[weekday] ?? [];
			const lastEnd = minutesOfTime(existing.at(-1)?.to ?? null);
			const from = lastEnd !== null ? Math.min(lastEnd + 60, 22 * 60) : 9 * 60;
			return {
				...current,
				[weekday]: [
					...existing,
					{
						key: nextKey(),
						from: parseTime(hhmm(from)),
						to: parseTime(hhmm(Math.min(from + 180, 23 * 60 + 30))),
						typeIds: [],
						validFrom: null,
						validUntil: null,
					},
				],
			};
		});

	const onSave = () => {
		setResult(null);
		const bad = WEEKDAYS.find(invalidDay);
		if (bad) {
			setResult({ tone: "error", text: t("invalid", { day: dayInText(bad) }) });
			return;
		}
		save.mutate(
			{
				organizationId,
				calendarId: calendar.id,
				rules: WEEKDAYS.flatMap((weekday) =>
					(days[weekday] ?? []).map((range) => ({
						weekday,
						startTime: textOf(range.from) ?? "00:00",
						endTime: textOf(range.to) ?? "00:00",
						typeIds: range.typeIds,
						validFrom: range.validFrom,
						validUntil: range.validUntil,
					})),
				),
			},
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("saved") });
					void onChanged();
				},
				onError: () => setResult({ tone: "error", text: tCommon("failed") }),
			},
		);
	};

	return (
		<div className="flex flex-col gap-5">
			<div className="flex flex-wrap items-center gap-3">
				<span className="font-display text-meta font-semibold text-ink">{t("template")}</span>
				<Button intent="ink" onPress={() => template([["08:30", "12:30"]])}>
					{t("templateMornings")}
				</Button>
				<Button
					intent="ink"
					onPress={() =>
						template([
							["09:00", "12:30"],
							["14:00", "18:30"],
						])
					}
				>
					{t("templateDays")}
				</Button>
			</div>
			<RulesTable
				days={days}
				dayName={dayName}
				dayInText={dayInText}
				invalidDay={invalidDay}
				onRangeChange={setRange}
				onAdd={addRange}
				onRemove={(weekday, key) =>
					setDays((current) => ({
						...current,
						[weekday]: (current[weekday] ?? []).filter((item) => item.key !== key),
					}))
				}
				onCopy={copyToWorkdays}
			/>
			<div>
				<Button isPending={save.isPending} onPress={onSave} intent="ink">
					{t("save")}
				</Button>
			</div>
			<ActionStatus result={result} />
		</div>
	);
}

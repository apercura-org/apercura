"use client";

import { Button, DatePicker, Form, Radio, RadioGroup, TimeField } from "@apercura/ui";
import { type CalendarDate, parseTime, type Time, today as todayIn } from "@internationalized/date";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useMemo, useState } from "react";
import { noonOf, parseIsoDate } from "~/lib/agenda-time";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda-shared";
import type { Calendar, CalendarEditorProps } from "./settings-shared";
import { minutesOfTime, textOf } from "./time-values";

export function ExceptionsEditor({ organizationId, calendar, onChanged }: CalendarEditorProps) {
	const t = useTranslations("Agenda.settings.exceptions");
	const tCommon = useTranslations("Agenda.common");
	const format = useFormatter();
	const trpc = useTRPC();
	const add = useMutation(trpc.calendar.addException.mutationOptions());
	const remove = useMutation(trpc.calendar.removeException.mutationOptions());
	const start = useMemo(() => todayIn(calendar.timeZone), [calendar.timeZone]);
	const [kind, setKind] = useState<"closed" | "open">("closed");
	const [span, setSpan] = useState<"days" | "time">("days");
	const [from, setFrom] = useState<CalendarDate | null>(start);
	const [until, setUntil] = useState<CalendarDate | null>(start);
	const [fromTime, setFromTime] = useState<Time | null>(parseTime("09:00"));
	const [untilTime, setUntilTime] = useState<Time | null>(parseTime("12:00"));
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

	const day = (iso: string | null) => {
		const date = parseIsoDate(iso);
		return date
			? format.dateTime(noonOf(date), {
					timeZone: "UTC",
					day: "numeric",
					month: "long",
					year: "numeric",
				})
			: "";
	};
	const labelOf = (item: Calendar["exceptions"][number]) => {
		const open = item.kind === "open";
		if (item.span === "days") {
			if (item.fromDate === item.untilDate) {
				return t(open ? "openDay" : "closedDay", { date: day(item.fromDate) });
			}
			return t(open ? "openDays" : "closedDays", {
				from: day(item.fromDate),
				until: day(item.untilDate),
			});
		}
		const [fromDate, fromClock] = (item.fromLocal ?? "").split("T");
		const [, untilClock] = (item.untilLocal ?? "").split("T");
		return t(open ? "openTime" : "closedTime", {
			date: day(fromDate ?? null),
			from: fromClock ?? "",
			to: untilClock ?? "",
		});
	};

	const invalid =
		span === "days"
			? !from || !until || until.compare(from) < 0
			: !from ||
				(minutesOfTime(untilTime) ?? 0) <= (minutesOfTime(fromTime) ?? 0) ||
				!fromTime ||
				!untilTime;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setResult(null);
		if (invalid || !from) {
			setResult({ tone: "error", text: t("invalid") });
			return;
		}
		const exception =
			span === "days"
				? {
						kind,
						span: "days" as const,
						fromDate: from.toString(),
						untilDate: (until ?? from).toString(),
					}
				: {
						kind,
						span: "time" as const,
						from: `${from.toString()}T${textOf(fromTime)}`,
						until: `${from.toString()}T${textOf(untilTime)}`,
					};
		add.mutate(
			{ organizationId, calendarId: calendar.id, exception },
			{
				onSuccess: () => {
					setResult({ tone: "success", text: t("added") });
					void onChanged();
				},
				onError: () => setResult({ tone: "error", text: tCommon("failed") }),
			},
		);
	};

	const sorted = [...calendar.exceptions].sort((a, b) =>
		(a.fromDate ?? a.fromLocal ?? "").localeCompare(b.fromDate ?? b.fromLocal ?? ""),
	);

	return (
		<div className="flex flex-col gap-6">
			{sorted.length === 0 ? (
				<p className="text-body text-ink">{t("empty")}</p>
			) : (
				<ul className="flex flex-col gap-2">
					{sorted.map((item) => {
						const label = labelOf(item);
						return (
							<li key={item.id} className="flex flex-wrap items-center justify-between gap-3">
								<span className="text-body text-ink">{label}</span>
								<Button
									intent="quiet"
									aria-label={t("removeLabel", { label })}
									isPending={remove.isPending && remove.variables?.exceptionId === item.id}
									onPress={() =>
										remove.mutate(
											{ organizationId, exceptionId: item.id },
											{ onSuccess: () => void onChanged() },
										)
									}
								>
									{t("remove")}
								</Button>
							</li>
						);
					})}
				</ul>
			)}
			<Form onSubmit={onSubmit} className="flex flex-col gap-4" validationBehavior="aria">
				<div className="grid gap-4 sm:grid-cols-2">
					<RadioGroup
						label={t("kind")}
						value={kind}
						onChange={(value) => setKind(value as "closed" | "open")}
					>
						<Radio value="closed">{t("kindClosed")}</Radio>
						<Radio value="open">{t("kindOpen")}</Radio>
					</RadioGroup>
					<RadioGroup
						label={t("span")}
						value={span}
						onChange={(value) => setSpan(value as "days" | "time")}
					>
						<Radio value="days">{t("spanDays")}</Radio>
						<Radio value="time">{t("spanTime")}</Radio>
					</RadioGroup>
				</div>
				{span === "days" ? (
					<div className="flex flex-wrap gap-4">
						<DatePicker label={t("from")} value={from} onChange={setFrom} isRequired />
						<DatePicker
							label={t("until")}
							value={until}
							onChange={setUntil}
							isRequired
							minValue={from ?? undefined}
							isInvalid={invalid}
							errorMessage={t("invalid")}
						/>
					</div>
				) : (
					<div className="flex flex-wrap gap-4">
						<DatePicker label={t("date")} value={from} onChange={setFrom} isRequired />
						<TimeField
							label={t("start")}
							value={fromTime}
							onChange={setFromTime}
							hourCycle={24}
							isRequired
						/>
						<TimeField
							label={t("end")}
							value={untilTime}
							onChange={setUntilTime}
							hourCycle={24}
							isRequired
							isInvalid={invalid}
							errorMessage={t("invalid")}
						/>
					</div>
				)}
				<div>
					<Button type="submit" intent="ink" isPending={add.isPending}>
						{t("add")}
					</Button>
				</div>
				<ActionStatus result={result} />
			</Form>
		</div>
	);
}

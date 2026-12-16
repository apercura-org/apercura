"use client";

import { DAY_PARTS, type DayPart } from "@apercura/core/locum";
import type { IsoWeekday } from "@apercura/core/time";
import { Button, DatePicker, Form, Radio, RadioGroup } from "@apercura/ui";
import { type CalendarDate, parseDate } from "@internationalized/date";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useLocumError, useLocumText } from "./locum-shared";
import { useFocusInvalid } from "./use-focus-invalid";
import { WeekdaysField } from "./weekdays-field";

/** The same part of the day on the chosen weekdays of a period, in one go. */
export function AvailabilityPeriod({
	today,
	until,
	labels,
}: {
	today: string;
	until: string;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.availability");
	const tDays = useTranslations("Locum.form.days");
	const text = useLocumText(labels);
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const { form, focusInvalid } = useFocusInvalid();
	const fill = useMutation(trpc.locum.availability.fill.mutationOptions());
	const bounds = { minValue: parseDate(today), maxValue: parseDate(until) };
	const [from, setFrom] = useState<CalendarDate | null>(null);
	const [to, setTo] = useState<CalendarDate | null>(null);
	const [weekdays, setWeekdays] = useState<readonly IsoWeekday[]>([1, 2, 3, 4, 5]);
	const [part, setPart] = useState<DayPart | "clear">("full");
	const [submitted, setSubmitted] = useState(false);
	const [result, setResult] = useState<Result>(null);
	// As in the mission form, a period without its last day is a single day.
	const last = to ?? from;
	const wrongPeriod = !from || !last || last.compare(from) < 0;

	const onSubmit = (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		setResult(null);
		if (wrongPeriod || weekdays.length === 0) {
			focusInvalid();
			return;
		}
		fill.mutate(
			{
				from: from.toString(),
				to: last.toString(),
				weekdays: [...weekdays],
				part: part === "clear" ? null : part,
			},
			{
				onSuccess: ({ written, taken }) => {
					setSubmitted(false);
					setResult(
						written + taken === 0
							? { tone: "error", text: tDays("noneFound") }
							: {
									tone: "success",
									text: [
										t("filled", { count: written }),
										...(taken > 0 ? [t("skipped", { count: taken })] : []),
									].join(" "),
								},
					);
					void queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
				},
				onError: (error) => setResult({ tone: "error", text: errorText(error) }),
			},
		);
	};

	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="max-w-3xl gap-5">
				<div className="flex flex-wrap gap-4">
					<DatePicker
						label={tDays("from")}
						value={from}
						onChange={setFrom}
						{...bounds}
						isInvalid={submitted && wrongPeriod}
						errorMessage={tDays("periodInvalid")}
					/>
					<DatePicker label={tDays("to")} value={to} onChange={setTo} {...bounds} />
				</div>
				<WeekdaysField
					value={weekdays}
					onChange={setWeekdays}
					error={submitted && weekdays.length === 0 ? t("noWeekday") : null}
				/>
				<RadioGroup
					label={t("periodPart")}
					value={part}
					onChange={(value) => setPart(value as DayPart | "clear")}
					orientation="horizontal"
				>
					{DAY_PARTS.map((item) => (
						<Radio key={item} value={item}>
							{text.part(item)}
						</Radio>
					))}
					<Radio value="clear">{t("clear")}</Radio>
				</RadioGroup>
				<div>
					<Button intent="ink" type="submit" isPending={fill.isPending} pendingLabel={t("saving")}>
						{t("fill")}
					</Button>
				</div>
				<ActionStatus result={result} />
			</Form>
		</div>
	);
}

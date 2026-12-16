"use client";

import { DAY_PARTS, type DayPart } from "@apercura/core/locum";
import { Button, ChevronLeftIcon, ChevronRightIcon, Radio, RadioGroup } from "@apercura/ui";
import { type CalendarDate, parseDate } from "@internationalized/date";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { noonOf, weekStart } from "~/lib/agenda-time";
import type { LocumLabels } from "~/lib/locum-labels";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useLocumError, useLocumText } from "./locum-shared";

type Days = inferRouterOutputs<AppRouter>["locum"]["availability"]["between"]["days"];
type Day = Pick<Days[number], "part" | "taken">;

const EMPTY: Day = { part: null, taken: [] };
const WEEK = [0, 1, 2, 3, 4, 5, 6] as const;
const holds = (part: DayPart | null, half: "morning" | "afternoon") =>
	part === "full" || part === half;
const isTaken = (day: Day, half: "morning" | "afternoon") =>
	day.taken.some((part) => holds(part, half));

/**
 * A month of the person's days. What to mark is chosen once, then each press marks a day: no
 * drag, the same gesture with a finger, a mouse or the keyboard (the grid pattern: arrows move,
 * Space presses). Every state is drawn as a shape and said in words, never by a colour alone.
 */
export function AvailabilityCalendar({
	today,
	until,
	labels,
}: {
	/** First and last days that can be marked. */
	today: string;
	until: string;
	labels: LocumLabels;
}) {
	const t = useTranslations("Locum.availability");
	const format = useFormatter();
	const text = useLocumText(labels);
	const errorText = useLocumError();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const headingId = useId();
	const first = parseDate(today);
	const last = parseDate(until);
	/** The day the Tab key lands on; its month is the one shown. */
	const [current, setCurrent] = useState(first);
	const [brush, setBrush] = useState<DayPart | "clear">("full");
	const [said, setSaid] = useState("");
	const [result, setResult] = useState<Result>(null);
	const grid = useRef<HTMLTableElement>(null);
	/** The last move came from the keyboard inside the grid: the focus follows it. */
	const moved = useRef(false);

	const month = current.set({ day: 1 });
	const gridStart = weekStart(month);
	const weeks = Math.ceil(month.add({ months: 1 }).compare(gridStart) / WEEK.length);
	const range = {
		from: gridStart.toString(),
		to: gridStart.add({ days: weeks * WEEK.length - 1 }).toString(),
	};
	const options = trpc.locum.availability.between.queryOptions(range);
	const query = useQuery({ ...options, placeholderData: keepPreviousData });
	const known = new Map(query.data?.days.map((day) => [day.date, day]));
	// The previous month stays drawn while the next one loads: its days say nothing of these.
	const isReady = query.isSuccess && !query.isPlaceholderData;

	const mutation = trpc.locum.availability.set.mutationOptions();
	const save = useMutation({
		...mutation,
		// One at a time, in the order pressed: the last press on a day is the one kept.
		scope: { id: "locum-availability" },
		onError: (error) => setResult({ tone: "error", text: errorText(error) }),
		onSettled: () => {
			// Reads back once the last press is saved, so a slower answer never undoes a newer one.
			if (queryClient.isMutating({ mutationKey: mutation.mutationKey }) > 1) return;
			void queryClient.invalidateQueries({ queryKey: trpc.locum.pathKey() });
		},
	});

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the current day changes.
	useEffect(() => {
		if (!moved.current) return;
		moved.current = false;
		grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
	}, [current.toString()]);

	const within = (date: CalendarDate) =>
		date.compare(first) < 0 ? first : date.compare(last) > 0 ? last : date;

	const onKeyDown = (event: KeyboardEvent) => {
		const monday = weekStart(current);
		const target: Record<string, CalendarDate> = {
			ArrowLeft: current.subtract({ days: 1 }),
			ArrowRight: current.add({ days: 1 }),
			ArrowUp: current.subtract({ weeks: 1 }),
			ArrowDown: current.add({ weeks: 1 }),
			Home: monday,
			End: monday.add({ days: 6 }),
			PageUp: current.subtract({ months: 1 }),
			PageDown: current.add({ months: 1 }),
		};
		const next = target[event.key];
		if (!next) return;
		event.preventDefault();
		moved.current = true;
		setCurrent(within(next));
	};

	const stateOf = (day: Day): string => {
		const taken = (["morning", "afternoon"] as const).filter((half) => isTaken(day, half));
		const [only] = taken;
		return [
			...(taken.length === 2 ? [t("taken.full")] : only ? [t(`taken.${only}`)] : []),
			...(day.part ? [t(`state.${day.part}`)] : taken.length === 0 ? [t("state.unknown")] : []),
		].join(", ");
	};

	const press = (date: CalendarDate, day: Day) => {
		setCurrent(date);
		const iso = date.toString();
		const full = isTaken(day, "morning") && isTaken(day, "afternoon");
		if (!isReady || full || within(date).compare(date) !== 0) return;
		const wanted = brush === "clear" ? null : brush;
		// What is left of the day once the half already taken is out of it.
		const free = (["morning", "afternoon"] as const).filter(
			(half) => !isTaken(day, half) && holds(wanted, half),
		);
		if (wanted && free.length === 0) return;
		const offered: DayPart | null = free.length === 2 ? "full" : (free[0] ?? null);
		// Pressed again, a day already marked this way is no longer marked.
		const part = offered === day.part ? null : offered;
		setResult(null);
		setSaid(t("set", { day: text.day(iso), state: stateOf({ ...day, part }) }));
		queryClient.setQueryData(options.queryKey, (data) =>
			data
				? {
						...data,
						days: [
							...data.days.filter((item) => item.date !== iso),
							{ date: iso, part, taken: day.taken },
						],
					}
				: data,
		);
		save.mutate({ date: iso, part });
	};

	const monthName = format.dateTime(noonOf(month), {
		timeZone: "UTC",
		month: "long",
		year: "numeric",
	});

	return (
		<div className="flex flex-col gap-5">
			<RadioGroup
				label={t("brush")}
				value={brush}
				onChange={(value) => setBrush(value as DayPart | "clear")}
				orientation="horizontal"
			>
				{DAY_PARTS.map((part) => (
					<Radio key={part} value={part}>
						{text.part(part)}
					</Radio>
				))}
				<Radio value="clear">{t("clear")}</Radio>
			</RadioGroup>
			<p className="max-w-[65ch] text-meta text-ink-muted">{t("hint")}</p>

			<div className="flex w-full max-w-xl flex-col gap-3">
				<div className="flex items-center justify-between gap-3">
					<Button
						intent="ink"
						size="icon"
						aria-label={t("previous")}
						isDisabled={month.compare(first) <= 0}
						onPress={() => setCurrent(within(month.subtract({ months: 1 })))}
					>
						<ChevronLeftIcon />
					</Button>
					<h3 id={headingId} aria-live="polite" className="type-subtitle text-ink">
						{monthName}
					</h3>
					<Button
						intent="ink"
						size="icon"
						aria-label={t("next")}
						isDisabled={month.add({ months: 1 }).compare(last) > 0}
						onPress={() => setCurrent(within(month.add({ months: 1 })))}
					>
						<ChevronRightIcon />
					</Button>
				</div>
				<table
					ref={grid}
					// biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the grid pattern, a table the arrow keys move in.
					role="grid"
					aria-labelledby={headingId}
					aria-busy={!isReady}
					onKeyDown={onKeyDown}
					className="w-full table-fixed border-separate border-spacing-1"
				>
					<thead>
						<tr>
							{WEEK.map((offset) => {
								const name = noonOf(gridStart.add({ days: offset }));
								return (
									<th
										key={offset}
										scope="col"
										abbr={format.dateTime(name, { timeZone: "UTC", weekday: "long" })}
										className="pb-1 text-center text-meta font-semibold text-ink-muted"
									>
										{format.dateTime(name, { timeZone: "UTC", weekday: "short" })}
									</th>
								);
							})}
						</tr>
					</thead>
					<tbody>
						{Array.from({ length: weeks }, (_, week) => {
							const monday = gridStart.add({ weeks: week });
							return (
								<tr key={monday.toString()}>
									{WEEK.map((offset) => {
										const date = monday.add({ days: offset });
										// The days around the month belong to the next page or the one before.
										if (date.month !== month.month) return <td key={offset} />;
										const iso = date.toString();
										const day = known.get(iso) ?? EMPTY;
										const outside = within(date).compare(date) !== 0;
										const full = isTaken(day, "morning") && isTaken(day, "afternoon");
										return (
											<td key={offset} className="p-0">
												<button
													type="button"
													tabIndex={date.compare(current) === 0 ? 0 : -1}
													aria-label={
														outside || !isReady
															? text.day(iso)
															: `${text.day(iso)}, ${stateOf(day)}`
													}
													aria-current={iso === today ? "date" : undefined}
													aria-disabled={outside || full || undefined}
													onClick={() => press(date, day)}
													className="flex min-h-14 w-full cursor-pointer flex-col items-center justify-between gap-1 rounded-field border border-field-edge px-1 py-1.5 text-body text-ink hover:border-ink aria-[current]:font-semibold aria-[current]:underline aria-disabled:cursor-default aria-disabled:border-rule-soft aria-disabled:text-ink-muted"
												>
													<span className="tabular">{date.day}</span>
													<Halves day={outside || !isReady ? EMPTY : day} hidden={outside} />
												</button>
											</td>
										);
									})}
								</tr>
							);
						})}
					</tbody>
				</table>
				<Legend />
			</div>
			{/* Each press is drawn at once and saved after the one before: until the last one is in,
			    the page says so to whoever is about to leave it. */}
			{save.isIdle || result ? null : (
				<p className="text-meta text-ink-muted">{save.isPending ? t("saving") : t("saved")}</p>
			)}
			<p aria-live="polite" className="sr-only">
				{said}
			</p>
			{result ? <ActionStatus result={result} /> : null}
		</div>
	);
}

/** The two halves of a day: filled when available, hatched when taken, empty when unknown. */
function Halves({ day, hidden = false }: { day: Day; hidden?: boolean }) {
	if (hidden) return <span className="h-3" />;
	return (
		<span
			aria-hidden="true"
			className="flex h-3 w-full max-w-9 overflow-hidden rounded-mark border border-ink"
		>
			{(["morning", "afternoon"] as const).map((half) => (
				<span
					key={half}
					data-state={
						isTaken(day, half) ? "taken" : holds(day.part, half) ? "available" : undefined
					}
					className="flex-1 border-ink first:border-e data-[state=available]:bg-ink data-[state=taken]:taken-hatch"
				/>
			))}
		</span>
	);
}

function Legend() {
	const t = useTranslations("Locum.availability");
	const entries: { name: string; day: Day }[] = [
		{ name: t("legend.available"), day: { part: "full", taken: [] } },
		{ name: t("legend.taken"), day: { part: null, taken: ["full"] } },
		{ name: t("clear"), day: EMPTY },
	];
	return (
		<div className="flex flex-col gap-1 text-meta text-ink-muted">
			<ul aria-label={t("legend.label")} className="flex flex-wrap gap-x-5 gap-y-1">
				{entries.map(({ name, day }) => (
					<li key={name} className="flex items-center gap-2">
						<span className="flex w-9">
							<Halves day={day} />
						</span>
						{name}
					</li>
				))}
			</ul>
			<p>{t("legend.halves")}</p>
		</div>
	);
}

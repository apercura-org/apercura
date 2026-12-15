"use client";

import {
	type ParsedNumber,
	parseAmountCents,
	parseDays,
	parseShareBps,
	RETROCESSION_LIMITS,
	type RetrocessionInput,
	type RetrocessionParty,
} from "@apercura/core/retrocession";
import {
	buttonClass,
	CloseIcon,
	cn,
	FieldDescription,
	FieldError,
	Input,
	Label,
} from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { RetrocessionBreakdown } from "./breakdown";

type Mode = "total" | "daily";
type FieldKind = "amount" | "share" | "days";
type Problem = { kind: FieldKind; reason: "empty" | "invalid" | "too_large" };

const PARSERS: Record<FieldKind, (text: string) => ParsedNumber> = {
	amount: parseAmountCents,
	share: parseShareBps,
	days: parseDays,
};

interface Values {
	mode: Mode;
	total: string;
	days: { id: number; text: string }[];
	share: string;
	travelTotal: string;
	travelShare: string;
	dailyAmount: string;
	dailyDays: string;
	paidTo: RetrocessionParty;
}

const EMPTY: Values = {
	mode: "total",
	total: "",
	days: [{ id: 1, text: "" }],
	share: "",
	travelTotal: "",
	travelShare: "",
	dailyAmount: "",
	dailyDays: "",
	paidTo: "owner",
};

const isBlank = (text: string) => text.trim() === "";

/** The split to compute, or every problem by field. An optional part left blank is left out. */
function readValues(values: Values): {
	input: RetrocessionInput | null;
	problems: Record<string, Problem>;
} {
	const problems: Record<string, Problem> = {};
	const read = (field: string, kind: FieldKind, text: string): number => {
		const parsed = PARSERS[kind](text);
		if (parsed.ok) return parsed.value;
		problems[field] = { kind, reason: parsed.reason };
		return 0;
	};

	// A blank day is not counted; with none filled in, the first one asks for its amount.
	const filled = values.days.filter((day) => !isBlank(day.text));
	const days = filled.length > 0 ? filled : values.days.slice(0, 1);
	const feeLinesCents =
		values.mode === "total"
			? [read("total", "amount", values.total)]
			: days.map((day) => read(`day-${day.id}`, "amount", day.text));
	const input: RetrocessionInput = {
		feeLinesCents,
		locumShareBps: read("share", "share", values.share),
	};
	if (!isBlank(values.travelTotal) || !isBlank(values.travelShare)) {
		input.travel = {
			totalCents: read("travelTotal", "amount", values.travelTotal),
			locumShareBps: read("travelShare", "share", values.travelShare),
		};
	}
	const asksDays = values.mode === "total";
	if (!isBlank(values.dailyAmount) || (asksDays && !isBlank(values.dailyDays))) {
		input.daily = {
			amountCents: read("dailyAmount", "amount", values.dailyAmount),
			days: asksDays ? read("dailyDays", "days", values.dailyDays) : feeLinesCents.length,
			paidTo: values.paidTo,
		};
	}
	return { input: Object.keys(problems).length > 0 ? null : input, problems };
}

/** A figure to type: its label, its hint, its box and its error. */
function FigureField({
	id,
	label,
	hint,
	error,
	whole = false,
	value,
	onChange,
	action,
	className = "max-w-sm",
}: {
	id: string;
	label: string;
	hint?: string;
	error?: string;
	/** Whole numbers only: the keypad without a decimal mark. */
	whole?: boolean;
	value: string;
	onChange: (value: string) => void;
	/** A control beside the box. */
	action?: ReactNode;
	className?: string;
}) {
	const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
	return (
		<div className={cn("flex flex-col gap-2", className)}>
			<Label htmlFor={id}>{label}</Label>
			{hint ? <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription> : null}
			<div className="flex items-center gap-2">
				{/* No `name`: the browser could then never put a figure in a URL. */}
				<Input
					id={id}
					type="text"
					inputMode={whole ? "numeric" : "decimal"}
					autoComplete="off"
					className="tabular"
					value={value}
					onChange={(event) => onChange(event.target.value)}
					aria-invalid={error ? true : undefined}
					aria-describedby={described.length > 0 ? described.join(" ") : undefined}
				/>
				{action}
			</div>
			<FieldError id={`${id}-error`}>{error}</FieldError>
		</div>
	);
}

/** Two choices drawn as Astryx's segmented control, on native radios. */
function Choice<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T;
	options: readonly { value: T; label: string }[];
	onChange: (value: T) => void;
}) {
	const id = useId();
	return (
		<div className="flex flex-col gap-2">
			<span id={id} className="text-meta font-semibold text-ink">
				{label}
			</span>
			<div role="radiogroup" aria-labelledby={id} className="segmented w-fit max-w-full">
				{options.map((option) => (
					<label key={option.value} className="segmented-item">
						<input
							type="radio"
							name={id}
							value={option.value}
							checked={option.value === value}
							onChange={() => onChange(option.value)}
							className="sr-only"
						/>
						{option.label}
					</label>
				))}
			</div>
		</div>
	);
}

function FieldGroup({
	legend,
	hint,
	children,
}: {
	legend: string;
	hint?: string;
	children: ReactNode;
}) {
	const hintId = useId();
	return (
		<fieldset className="flex min-w-0 flex-col gap-4" aria-describedby={hint ? hintId : undefined}>
			<legend className="type-subtitle mb-4 text-ink">{legend}</legend>
			{hint ? (
				<FieldDescription id={hintId} className="max-w-[65ch]">
					{hint}
				</FieldDescription>
			) : null}
			{children}
		</fieldset>
	);
}

/**
 * The calculator of a locum period's fee split. Everything happens here, in the browser: no
 * request, nothing in the URL, nothing stored. The result shows on submit, then follows what is
 * typed, as the errors do.
 */
export function RetrocessionCalculator() {
	const t = useTranslations("Retrocession.form");
	const id = useId();
	const [values, setValues] = useState(EMPTY);
	const [attempt, setAttempt] = useState(0);
	const form = useRef<HTMLFormElement>(null);
	const result = useRef<HTMLHeadingElement>(null);
	const addDay = useRef<HTMLButtonElement>(null);

	const { input, problems } = readValues(values);
	const set = (change: Partial<Values>) => setValues((current) => ({ ...current, ...change }));

	// Each submit moves the focus to what it gave: the result, or the first field to correct.
	useEffect(() => {
		if (attempt === 0) return;
		const target =
			result.current ?? form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
		target?.focus();
	}, [attempt]);

	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setAttempt((count) => count + 1);
	};
	const field = (name: string) => {
		const problem = attempt > 0 ? problems[name] : undefined;
		return {
			id: `${id}-${name}`,
			error: problem ? t(`errors.${problem.kind}.${problem.reason}`) : undefined,
		};
	};

	const append = () => {
		const next = Math.max(...values.days.map((day) => day.id)) + 1;
		set({ days: [...values.days, { id: next, text: "" }] });
		// The new field exists once React has rendered it.
		requestAnimationFrame(() => document.getElementById(`${id}-day-${next}`)?.focus());
	};
	const remove = (dayId: number) => {
		set({ days: values.days.filter((day) => day.id !== dayId) });
		addDay.current?.focus();
	};

	return (
		<div className="flex flex-col gap-12">
			{/* `dialog`: a submit before this island is hydrated does nothing rather than reload. */}
			<form
				ref={form}
				method="dialog"
				noValidate
				onSubmit={submit}
				className="flex flex-col gap-10"
			>
				<FieldGroup legend={t("feesLegend")} hint={t("feesHint")}>
					<Choice
						label={t("modeLabel")}
						value={values.mode}
						onChange={(mode) => set({ mode })}
						options={[
							{ value: "total", label: t("modeTotal") },
							{ value: "daily", label: t("modeDaily") },
						]}
					/>
					{values.mode === "total" ? (
						<FigureField
							{...field("total")}
							label={t("total")}
							value={values.total}
							onChange={(total) => set({ total })}
						/>
					) : (
						<>
							<FieldDescription>{t("dayHint")}</FieldDescription>
							<ol className="flex flex-col gap-4">
								{values.days.map((day, index) => (
									<li key={day.id}>
										<FigureField
											{...field(`day-${day.id}`)}
											label={t("day", { number: index + 1 })}
											value={day.text}
											onChange={(text) =>
												set({
													days: values.days.map((other) =>
														other.id === day.id ? { ...other, text } : other,
													),
												})
											}
											action={
												values.days.length > 1 ? (
													<button
														type="button"
														className={buttonClass("quiet", "icon")}
														aria-label={t("removeDay", { number: index + 1 })}
														onClick={() => remove(day.id)}
													>
														<CloseIcon className="size-5" />
													</button>
												) : null
											}
										/>
									</li>
								))}
							</ol>
							<div>
								<button
									ref={addDay}
									type="button"
									className={buttonClass("ink")}
									onClick={append}
									disabled={values.days.length >= RETROCESSION_LIMITS.days}
								>
									{t("addDay")}
								</button>
							</div>
						</>
					)}
					<FigureField
						{...field("share")}
						label={t("share")}
						hint={t("shareHint")}
						value={values.share}
						onChange={(share) => set({ share })}
					/>
				</FieldGroup>

				<FieldGroup legend={t("travelLegend")}>
					<FigureField
						{...field("travelTotal")}
						label={t("travelTotal")}
						value={values.travelTotal}
						onChange={(travelTotal) => set({ travelTotal })}
					/>
					<FigureField
						{...field("travelShare")}
						label={t("travelShare")}
						hint={t("travelShareHint")}
						value={values.travelShare}
						onChange={(travelShare) => set({ travelShare })}
					/>
				</FieldGroup>

				<FieldGroup legend={t("dailyLegend")} hint={t("dailyHint")}>
					<FigureField
						{...field("dailyAmount")}
						label={t("dailyAmount")}
						hint={values.mode === "daily" ? t("dailyDaysCounted") : undefined}
						value={values.dailyAmount}
						onChange={(dailyAmount) => set({ dailyAmount })}
					/>
					{values.mode === "total" ? (
						<FigureField
							{...field("dailyDays")}
							label={t("dailyDays")}
							whole
							value={values.dailyDays}
							onChange={(dailyDays) => set({ dailyDays })}
						/>
					) : null}
					<Choice
						label={t("paidTo")}
						value={values.paidTo}
						onChange={(paidTo) => set({ paidTo })}
						options={[
							{ value: "owner", label: t("paidToOwner") },
							{ value: "locum", label: t("paidToLocum") },
						]}
					/>
				</FieldGroup>

				<div>
					<button type="submit" className={buttonClass("stamp", "lg")}>
						{t("submit")}
					</button>
				</div>
			</form>

			{attempt > 0 && input ? (
				<section aria-labelledby={`${id}-result`} className="flex flex-col gap-4">
					<h2
						ref={result}
						id={`${id}-result`}
						tabIndex={-1}
						className="type-title scroll-mt-6 text-ink outline-none"
					>
						{t("resultHeading")}
					</h2>
					<RetrocessionBreakdown input={input} />
				</section>
			) : null}
		</div>
	);
}

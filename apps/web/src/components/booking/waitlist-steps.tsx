"use client";

import { type DayHalf, weekdaysUntil } from "@apercura/core/booking";
import type { IsoWeekday } from "@apercura/core/time";
import {
	Button,
	Checkbox,
	DatePicker,
	FieldError,
	Form,
	Notice,
	TextField,
	useFieldValidation,
} from "@apercura/ui";
import { today as todayIn } from "@internationalized/date";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useId, useRef, useState } from "react";
import { parseIsoDate } from "~/lib/agenda-time";
import { weekdayLabel } from "~/lib/schedule-text";
import { localDayLabel } from "~/lib/slot-format";
import { useTRPCClient } from "~/trpc/client";
import { AltchaCheck, type AltchaHandle } from "./altcha-check";
import type { WaitlistDetails, WaitlistRequest } from "./booking-state";
import { type BookingCalendar, type BookingType, bookingErrorCode } from "./booking-types";
import { CodeEntry } from "./code-entry";
import { StepActions } from "./step-actions";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly IsoWeekday[];
const HALVES = ["morning", "afternoon"] as const satisfies readonly DayHalf[];
/** The latest date the server takes (`BOOKING_LIMITS.waitlistMaxDays`). */
const MAX_DAYS = 180;

/** Codes of `booking.waitlist.*` with words of their own; the others read as a booking's. */
const OWN_ERRORS = new Set([
	"WAITLIST_FULL",
	"NOT_FOUND",
	"CODE_EXPIRED",
	"TOO_MANY_ATTEMPTS",
	"RESEND_LIMIT",
]);

function useErrorText() {
	const t = useTranslations("booking.panel");
	return (code: string) =>
		OWN_ERRORS.has(code)
			? t(`waitlist.errors.${code}` as "waitlist.errors.NOT_FOUND")
			: t(`errors.${code}` as "errors.generic");
}

/** Checkboxes answering one question: the legend names it, the error belongs to the group. */
function CheckboxSet<T extends string | number>({
	legend,
	options,
	chosen,
	onChange,
	validate,
}: {
	legend: string;
	options: readonly { value: T; label: string }[];
	chosen: readonly T[];
	onChange: (chosen: T[]) => void;
	validate: (chosen: readonly T[]) => string | null;
}) {
	const errorId = useId();
	const group = useRef<HTMLFieldSetElement>(null);
	const { error } = useFieldValidation({ element: group, value: chosen, validate });
	return (
		<fieldset
			ref={group}
			tabIndex={-1}
			aria-describedby={error ? errorId : undefined}
			data-invalid={error ? "" : undefined}
			className="flex flex-col gap-2 outline-none"
		>
			<legend className="text-meta font-semibold text-ink">{legend}</legend>
			<div className="flex flex-wrap gap-x-5 gap-y-1">
				{options.map(({ value, label }) => (
					<Checkbox
						key={value}
						isSelected={chosen.includes(value)}
						onChange={(selected) =>
							onChange(
								options
									.map((option) => option.value)
									.filter((item) => (item === value ? selected : chosen.includes(item))),
							)
						}
					>
						{label}
					</Checkbox>
				))}
			</div>
			<FieldError id={errorId}>{error}</FieldError>
		</fieldset>
	);
}

/** "Tell me if an earlier slot comes free": the address, and what suits the person. */
export function WaitlistStep({
	calendar,
	type,
	details,
	onDetails,
	onBack,
	onJoined,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	details: WaitlistDetails;
	onDetails: (details: WaitlistDetails) => void;
	onBack: () => void;
	onJoined: (request: WaitlistRequest) => void;
}) {
	const t = useTranslations("booking.panel");
	const locale = useLocale();
	const client = useTRPCClient();
	const errorText = useErrorText();
	const altcha = useRef<AltchaHandle>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const set = (patch: Partial<WaitlistDetails>) => onDetails({ ...details, ...patch });
	const first = todayIn(calendar.timeZone);
	const last = first.add({ days: MAX_DAYS });
	const chosen = parseIsoDate(details.lastDate);
	const outOfRange = chosen !== null && (chosen.compare(first) < 0 || chosen.compare(last) > 0);

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!details.lastDate || outOfRange) return;
		const website = new FormData(event.currentTarget).get("website");
		setPending(true);
		setError(null);
		try {
			const proof = await altcha.current?.solve();
			if (!proof) {
				setError("PROOF_REQUIRED");
				return;
			}
			const { token } = await client.booking.waitlist.join.mutate({
				calendarId: calendar.id,
				typeId: type.id,
				email: details.email,
				lastDate: details.lastDate,
				weekdays: [...details.weekdays],
				dayHalves: [...details.dayHalves],
				locale,
				altcha: proof,
				...(typeof website === "string" && website ? { website } : {}),
			});
			onJoined({ token, sentAt: Date.now() });
		} catch (caught) {
			setError(bookingErrorCode(caught));
		} finally {
			// A solved challenge buys one request: the next attempt solves a new one.
			altcha.current?.reset();
			setPending(false);
		}
	};

	return (
		<Form onSubmit={(event) => void submit(event)}>
			<div className="flex max-w-[60ch] flex-col gap-2">
				<p className="text-body text-ink">{t("waitlist.lead")}</p>
				<p className="text-body font-semibold text-ink">
					{t("waitlist.reason", { reason: type.name })}
				</p>
			</div>
			<TextField
				name="email"
				type="email"
				label={t("details.email")}
				description={t("waitlist.emailHint")}
				autoComplete="email"
				inputMode="email"
				value={details.email}
				onChange={(email) => set({ email })}
				isRequired
				maxLength={254}
				validate={(value) => (EMAIL.test(value.trim()) ? null : t("details.invalidEmail"))}
			/>
			<DatePicker
				label={t("waitlist.lastDate")}
				description={t("waitlist.lastDateHint")}
				value={chosen}
				onChange={(date) => set({ lastDate: date?.toString() ?? null })}
				minValue={first}
				maxValue={last}
				isRequired
				isInvalid={outOfRange}
				errorMessage={t("waitlist.lastDateInvalid", {
					date: localDayLabel(last.toString(), locale, "long"),
				})}
			/>
			<CheckboxSet
				legend={t("waitlist.weekdays")}
				options={WEEKDAYS.map((value) => ({ value, label: weekdayLabel(value, locale) }))}
				chosen={details.weekdays}
				onChange={(weekdays) => set({ weekdays })}
				validate={(weekdays) => {
					if (weekdays.length === 0) return t("waitlist.weekdaysRequired");
					if (!details.lastDate || outOfRange) return null;
					const possible = weekdaysUntil(first, details.lastDate);
					return weekdays.some((weekday) => possible.has(weekday))
						? null
						: t("waitlist.weekdaysTooLate");
				}}
			/>
			<CheckboxSet
				legend={t("waitlist.halves")}
				options={HALVES.map((value) => ({ value, label: t(`waitlist.${value}`) }))}
				chosen={details.dayHalves}
				onChange={(dayHalves) => set({ dayHalves })}
				validate={(halves) => (halves.length === 0 ? t("waitlist.halvesRequired") : null)}
			/>
			{/* Honeypot: out of sight and out of the tab order, filled only by naive bots. */}
			<div aria-hidden="true" className="absolute -start-[200vw] h-px w-px overflow-hidden">
				<label>
					{t("details.website")}
					<input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
				</label>
			</div>
			<AltchaCheck ref={altcha} />
			<div className="flex max-w-[60ch] flex-col gap-1 text-meta text-ink-muted">
				<p>{t("waitlist.frequency")}</p>
				<p>{t("waitlist.privacy")}</p>
			</div>
			{error ? <Notice tone="error" title={errorText(error)} /> : null}
			<StepActions
				onBack={onBack}
				primary={
					<Button
						type="submit"
						intent="stamp"
						size="lg"
						isPending={pending}
						pendingLabel={t("pending")}
					>
						{t("details.submit")}
					</Button>
				}
			/>
		</Form>
	);
}

/** The code that proves the address: nothing waits before it. */
export function WaitlistCodeStep({
	email,
	request,
	onResent,
	onBack,
	onDone,
}: {
	email: string;
	request: WaitlistRequest;
	onResent: (sentAt: number) => void;
	onBack: () => void;
	onDone: () => void;
}) {
	const t = useTranslations("booking.panel.waitlist");
	const client = useTRPCClient();
	const errorText = useErrorText();
	const { token } = request;
	return (
		<CodeEntry
			email={email}
			sentAt={request.sentAt}
			verify={async (code) => {
				const outcome = await client.booking.waitlist.verify.mutate({ token, code });
				if (outcome.status === "invalid_code") {
					return outcome.attemptsLeft;
				}
				onDone();
				return null;
			}}
			resend={async () => (await client.booking.waitlist.resendCode.mutate({ token })).sendsLeft}
			errorText={errorText}
			submitLabel={t("codeSubmit")}
			restartLabel={t("restart")}
			onResent={onResent}
			onBack={onBack}
			onRestart={onBack}
		/>
	);
}

export function WaitlistDoneStep({
	details,
	onClose,
}: {
	details: WaitlistDetails;
	onClose: () => void;
}) {
	const t = useTranslations("booking.panel");
	const locale = useLocale();
	return (
		<div className="flex flex-col gap-6">
			<div className="flex max-w-[60ch] flex-col gap-2 text-body text-ink">
				<p>
					{t("waitlist.doneBody", {
						email: details.email,
						date: localDayLabel(details.lastDate ?? "", locale, "long"),
					})}
				</p>
				<p>{t("waitlist.doneNote")}</p>
				<p>{t("waitlist.frequency")}</p>
			</div>
			<StepActions
				onBack={null}
				primary={
					<Button intent="stamp" size="lg" onPress={onClose}>
						{t("done.close")}
					</Button>
				}
			/>
		</div>
	);
}

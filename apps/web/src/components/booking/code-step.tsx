"use client";

import { Button, Form, Notice, OtpField } from "@apercura/ui";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { slotParts } from "~/lib/slot-format";
import { useTRPCClient } from "~/trpc/client";
import type { BookingResult, HeldSlot } from "./booking-state";
import { BookingSummary, type HomeCommune } from "./booking-summary";
import { type BookingCalendar, type BookingType, bookingErrorCode } from "./booking-types";
import { StepActions } from "./step-actions";

const RESEND_COOLDOWN_MS = 60_000;
/** The 6-digit code sent by email: checked, resent after a cooldown, or a dead end to start over. */
export function CodeStep({
	calendar,
	type,
	practitionerName,
	slotMs,
	commune,
	email,
	hold,
	onResent,
	onBack,
	onRestart,
	onDone,
	onTaken,
}: {
	calendar: BookingCalendar;
	type: BookingType;
	practitionerName: string;
	slotMs: number;
	commune: HomeCommune | null;
	email: string;
	hold: HeldSlot;
	onResent: (sentAt: number) => void;
	onBack: () => void;
	onRestart: () => void;
	onDone: (result: BookingResult) => void;
	onTaken: (alternatives: Date[]) => void;
}) {
	const t = useTranslations("booking.panel");
	const locale = useLocale();
	const client = useTRPCClient();
	const [code, setCode] = useState("");
	const [pending, setPending] = useState(false);
	const [fieldError, setFieldError] = useState<string | null>(null);
	/**
	 * Counts the errors shown on the code field. Each one moves the focus back to the field once
	 * the error is rendered, so a screen reader reads the label, the error and the attempts left
	 * (a server answer otherwise changes the page silently while the focus sits on the button).
	 */
	const [errorShown, setErrorShown] = useState(0);
	const codeField = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (errorShown > 0) {
			codeField.current?.querySelector("input")?.focus();
		}
	}, [errorShown]);
	const showFieldError = (message: string) => {
		setFieldError(message);
		setErrorShown((count) => count + 1);
	};
	/** A dead end for this hold (expired, too many attempts…): only "choose again" remains. */
	const [fatal, setFatal] = useState<string | null>(null);
	const [info, setInfo] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1_000);
		return () => window.clearInterval(timer);
	}, []);
	const waitSeconds = Math.max(0, Math.ceil((hold.sentAt + RESEND_COOLDOWN_MS - now) / 1_000));
	const heldUntil = slotParts(hold.expiresAt.getTime(), calendar.timeZone, locale).time;
	const ref = { holdId: hold.holdId, holdToken: hold.holdToken };

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!/^\d{6}$/.test(code)) {
			showFieldError(t("code.required"));
			return;
		}
		setPending(true);
		setFieldError(null);
		setInfo(null);
		try {
			const outcome = await client.booking.verify.mutate({ ...ref, code });
			if (outcome.status === "invalid_code") {
				if (outcome.attemptsLeft === 0) {
					setFatal("TOO_MANY_ATTEMPTS");
				} else {
					showFieldError(t("code.invalid", { count: outcome.attemptsLeft }));
				}
				return;
			}
			if (outcome.status === "slot_taken") {
				onTaken(outcome.alternatives);
				return;
			}
			onDone({
				status: outcome.status,
				appointmentId: hold.holdId,
				startsAt: new Date(outcome.startsAt),
				pendingUntil: outcome.pendingUntil ? new Date(outcome.pendingUntil) : null,
			});
		} catch (caught) {
			const code = bookingErrorCode(caught);
			if (["CODE_EXPIRED", "TOO_MANY_ATTEMPTS", "NOT_FOUND", "TRANSITION_REFUSED"].includes(code)) {
				setFatal(code);
			} else {
				setInfo(t(`errors.${code}` as "errors.generic"));
			}
		} finally {
			setPending(false);
		}
	};

	const resend = async () => {
		setInfo(null);
		try {
			const result = await client.booking.resendCode.mutate(ref);
			onResent(Date.now());
			const left =
				result.sendsLeft > 0
					? t("code.sendsLeft", { count: result.sendsLeft })
					: t("code.noSendsLeft");
			setInfo(`${t("code.resent", { email })} ${left}`);
		} catch (caught) {
			const code = bookingErrorCode(caught);
			if (code === "RESEND_LIMIT" || code === "TRANSITION_REFUSED") {
				setFatal(code);
			} else {
				setInfo(t(`errors.${code}` as "errors.generic"));
			}
		}
	};

	if (fatal) {
		return (
			<div className="flex flex-col gap-6">
				<Notice tone="error" title={t(`errors.${fatal}` as "errors.generic")} />
				<StepActions
					onBack={null}
					primary={
						<Button intent="stamp" size="lg" onPress={onRestart}>
							{t("errors.restart")}
						</Button>
					}
				/>
			</div>
		);
	}

	return (
		<Form onSubmit={(event) => void submit(event)}>
			<p className="max-w-[60ch] text-body text-ink">{t("code.lead", { email })}</p>
			<div ref={codeField}>
				<OtpField
					name="code"
					label={t("code.field")}
					description={t("code.hint")}
					value={code}
					onChange={(value) => {
						setCode(value);
						setFieldError(null);
					}}
					isRequired
					isInvalid={fieldError !== null}
					errorMessage={fieldError ?? undefined}
				/>
			</div>
			<p className="tabular text-meta text-ink">{t("code.held", { time: heldUntil })}</p>
			<div className="flex flex-col items-start gap-2">
				<Button intent="ink" isDisabled={waitSeconds > 0} onPress={() => void resend()}>
					{waitSeconds > 0 ? t("code.resendIn", { seconds: waitSeconds }) : t("code.resend")}
				</Button>
				{/* Mounted before it has anything to say: screen readers skip a live region that
				    appears together with its text. */}
				<p role="status" className="text-meta text-ink empty:hidden">
					{info}
				</p>
			</div>
			<BookingSummary
				calendar={calendar}
				type={type}
				practitionerName={practitionerName}
				slotMs={slotMs}
				commune={commune}
			/>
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
						{t("code.submit")}
					</Button>
				}
			/>
		</Form>
	);
}

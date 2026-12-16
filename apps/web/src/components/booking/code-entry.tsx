"use client";

import { Button, Form, Notice, OtpField } from "@apercura/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { bookingErrorCode } from "./booking-types";
import { StepActions } from "./step-actions";

const RESEND_COOLDOWN_MS = 60_000;

/** Answers that leave nothing to do with this code: only starting over remains. */
const DEAD_ENDS = new Set([
	"CODE_EXPIRED",
	"TOO_MANY_ATTEMPTS",
	"NOT_FOUND",
	"TRANSITION_REFUSED",
	"RESEND_LIMIT",
]);

/**
 * The 6-digit code sent by email, for a booking and for the waiting list: checked, resent after a
 * cooldown, or a dead end to start over.
 */
export function CodeEntry({
	email,
	sentAt,
	verify,
	resend,
	errorText,
	submitLabel,
	restartLabel,
	onResent,
	onBack,
	onRestart,
	held,
	children,
}: {
	email: string;
	/** Client clock of the last code email. */
	sentAt: number;
	/** Checks the code: the attempts left when it is wrong, null once the step is over. */
	verify: (code: string) => Promise<number | null>;
	/** Asks for a new code; returns how many more can be sent. */
	resend: () => Promise<number>;
	errorText: (code: string) => string;
	submitLabel: string;
	restartLabel: string;
	onResent: (sentAt: number) => void;
	onBack: () => void;
	onRestart: () => void;
	/** Until when something is kept for the person, under the field. */
	held?: string;
	children?: ReactNode;
}) {
	const t = useTranslations("booking.panel");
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
	/** A dead end (expired, too many attempts…): only starting over remains. */
	const [fatal, setFatal] = useState<string | null>(null);
	const [info, setInfo] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1_000);
		return () => window.clearInterval(timer);
	}, []);
	const waitSeconds = Math.max(0, Math.ceil((sentAt + RESEND_COOLDOWN_MS - now) / 1_000));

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
			const attemptsLeft = await verify(code);
			if (attemptsLeft === 0) {
				setFatal("TOO_MANY_ATTEMPTS");
			} else if (attemptsLeft !== null) {
				showFieldError(t("code.invalid", { count: attemptsLeft }));
			}
		} catch (caught) {
			const code = bookingErrorCode(caught);
			if (DEAD_ENDS.has(code)) {
				setFatal(code);
			} else {
				setInfo(errorText(code));
			}
		} finally {
			setPending(false);
		}
	};

	const askAgain = async () => {
		setInfo(null);
		try {
			const sendsLeft = await resend();
			onResent(Date.now());
			const left =
				sendsLeft > 0 ? t("code.sendsLeft", { count: sendsLeft }) : t("code.noSendsLeft");
			setInfo(`${t("code.resent", { email })} ${left}`);
		} catch (caught) {
			const code = bookingErrorCode(caught);
			if (DEAD_ENDS.has(code)) {
				setFatal(code);
			} else {
				setInfo(errorText(code));
			}
		}
	};

	if (fatal) {
		return (
			<div className="flex flex-col gap-6">
				<Notice tone="error" title={errorText(fatal)} />
				<StepActions
					onBack={null}
					primary={
						<Button intent="stamp" size="lg" onPress={onRestart}>
							{restartLabel}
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
			{held ? <p className="tabular text-meta text-ink">{held}</p> : null}
			<div className="flex flex-col items-start gap-2">
				<Button intent="ink" isDisabled={waitSeconds > 0} onPress={() => void askAgain()}>
					{waitSeconds > 0 ? t("code.resendIn", { seconds: waitSeconds }) : t("code.resend")}
				</Button>
				{/* Mounted before it has anything to say: screen readers skip a live region that
				    appears together with its text. */}
				<p role="status" className="text-meta text-ink empty:hidden">
					{info}
				</p>
			</div>
			{children}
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
						{submitLabel}
					</Button>
				}
			/>
		</Form>
	);
}

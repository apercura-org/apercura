"use client";

import { PATIENT_MESSAGE_MAX_LENGTH } from "@apercura/core/booking";
import { Notice } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { MessageForm, MessageList } from "~/components/message-parts";
import { useTRPCClient } from "~/trpc/client";
import { bookingErrorCode, type ManagedAppointment } from "./booking-types";

type Thread = NonNullable<ManagedAppointment["messages"]>;

/**
 * The messages between the patient and the practice about this appointment. What to do in an
 * emergency comes before the field, whatever the state: nobody watches these messages.
 */
export function AppointmentMessages({
	token,
	thread,
	timeZone,
	onChanged,
}: {
	token: string;
	thread: Thread;
	timeZone: string;
	onChanged: (thread: Thread | null) => void;
}) {
	const t = useTranslations("PatientMessages.patient");
	const tSchedule = useTranslations("Schedule");
	const locale = useLocale();
	const client = useTRPCClient();
	const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
	const send = useMutation({
		mutationFn: (text: string) => client.booking.manage.sendMessage.mutate({ token, text }),
	});
	const onSend = async (text: string) => {
		setResult(null);
		try {
			onChanged(await send.mutateAsync(text));
			setResult({ tone: "success", text: t("sent") });
			return true;
		} catch (error) {
			const code = bookingErrorCode(error);
			setResult({
				tone: "error",
				text:
					code === "RATE_LIMITED"
						? t("errors.limit")
						: code === "MESSAGES_CLOSED" || code === "NOT_FOUND"
							? t("errors.closed")
							: t("errors.failed"),
			});
			return false;
		}
	};
	const numbers = new Intl.ListFormat(locale, { type: "disjunction" }).format(
		thread.emergencyNumbers,
	);
	return (
		<section aria-labelledby="appointment-messages" className="flex flex-col gap-4">
			<h2 id="appointment-messages" className="type-title text-ink">
				{t("heading")}
			</h2>
			<Notice role="none" title={t("notEmergency")}>
				{tSchedule("emergency", { numbers })} {t("delay")}
			</Notice>
			{thread.state === "open" ? (
				<MessageForm
					labels={{
						field: t("field"),
						hint: t("hint", { max: PATIENT_MESSAGE_MAX_LENGTH }),
						invalid: t("invalid", { max: PATIENT_MESSAGE_MAX_LENGTH }),
						send: t("send"),
						sending: t("sending"),
					}}
					isPending={send.isPending}
					onSend={onSend}
				/>
			) : (
				<p className="max-w-[65ch] text-body text-ink">{t(`state.${thread.state}`)}</p>
			)}
			<div aria-live="polite" aria-atomic="true">
				{result ? (
					<Notice tone={result.tone} role="none">
						{result.text}
					</Notice>
				) : null}
			</div>
			{thread.messages.length > 0 ? (
				<MessageList
					label={t("listLabel")}
					timeZone={timeZone}
					messages={thread.messages.map(({ number, side, text, at }) => ({
						number,
						who: t(side === "patient" ? "you" : "practice"),
						text,
						at: new Date(at),
					}))}
				/>
			) : null}
		</section>
	);
}

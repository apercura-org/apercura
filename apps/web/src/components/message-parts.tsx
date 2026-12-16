"use client";

import { PATIENT_MESSAGE_MAX_LENGTH, patientMessageText } from "@apercura/core/booking";
import { Button, Form, TextAreaField } from "@apercura/ui";
import { useFormatter } from "next-intl";
import { type FormEvent, useRef, useState } from "react";

/*
 * What the patient's page and the practitioner space share of a conversation about an appointment:
 * the field and the list. Each side brings its own words.
 */

/** One message, checked here as the server does, with its error linked to the field. */
export function MessageForm({
	labels,
	isPending,
	onSend,
}: {
	labels: { field: string; hint: string; invalid: string; send: string; sending: string };
	isPending: boolean;
	/** Resolves to whether it was sent: the field keeps what was not. */
	onSend: (text: string) => Promise<boolean>;
}) {
	const field = useRef<HTMLTextAreaElement>(null);
	const [value, setValue] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const text = patientMessageText(value);
	const onSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setSubmitted(true);
		if (text === null) {
			// Once the error is drawn, so that it is read with the field.
			requestAnimationFrame(() => field.current?.focus());
			return;
		}
		if (!(await onSend(text))) return;
		// Unless the person went on typing meanwhile.
		setValue((current) => (current === value ? "" : current));
		setSubmitted(false);
	};
	return (
		<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
			<TextAreaField
				ref={field}
				label={labels.field}
				description={labels.hint}
				value={value}
				onChange={setValue}
				rows={5}
				maxLength={PATIENT_MESSAGE_MAX_LENGTH}
				isRequired
				isInvalid={submitted && text === null}
				errorMessage={labels.invalid}
			/>
			<div>
				<Button
					intent="ink"
					size="lg"
					type="submit"
					isPending={isPending}
					pendingLabel={labels.sending}
				>
					{labels.send}
				</Button>
			</div>
		</Form>
	);
}

export interface PrintedMessage {
	number: number;
	/** Who wrote it, as this side calls them. */
	who: string;
	text: string;
	at: Date;
}

/** The messages, latest first under the field that adds one, at the practice's clock. */
export function MessageList({
	label,
	messages,
	timeZone,
}: {
	label: string;
	messages: readonly PrintedMessage[];
	timeZone: string;
}) {
	const format = useFormatter();
	return (
		<ol
			aria-label={label}
			className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft"
		>
			{messages.toReversed().map((message) => (
				<li key={message.number} className="flex flex-col gap-1 py-4">
					<div className="flex flex-wrap items-baseline gap-x-3">
						<span className="font-semibold text-body text-ink">{message.who}</span>
						<time dateTime={message.at.toISOString()} className="text-meta text-ink-muted tabular">
							{format.dateTime(message.at, {
								timeZone,
								day: "numeric",
								month: "long",
								year: "numeric",
								hour: "2-digit",
								minute: "2-digit",
							})}
						</time>
					</div>
					<p className="max-w-[65ch] whitespace-pre-line break-words text-body text-ink">
						{message.text}
					</p>
				</li>
			))}
		</ol>
	);
}

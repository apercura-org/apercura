"use client";

import { Badge, Button, Dialog, DialogTrigger, Form, TextAreaField } from "@apercura/ui";
import { useMutation } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { type ComponentProps, type FormEvent, type ReactNode, useId, useState } from "react";
import { Link } from "~/i18n/navigation";
import { conversationMessageSchema, LOCUM_FIELDS } from "~/lib/locum-schema";
import { messageParts } from "~/lib/message-links";
import { errorCode } from "../agenda/agenda-shared";
import { PagedList, type Result } from "../locum/locum-shared";
import { useFocusInvalid } from "../locum/use-focus-invalid";

/*
 * What a conversation looks like, whoever it is with: the messages about a replacement and those
 * between two colleagues have their own procedures and rules, and share these parts and words.
 */

/** New messages are asked for this often while the page is in front, never behind. */
export const MESSAGES_REFRESH_MS = 15_000;

/** A message as both modules return it. */
export interface PrintedMessage {
	id: string;
	number: number;
	/** Written by the reader, who may delete it. */
	mine: boolean;
	/** Null once the account is gone. */
	author: string | null;
	/** Null once deleted. */
	text: string | null;
	at: Date;
}

/** What an action told, said next to the form, and the sentence of its refusals. */
export interface Reporting {
	onResult: (result: Result) => void;
	errorText: (error: unknown) => string;
	refresh: () => unknown;
}

/** One text, checked here and by the server, with its error linked to it. */
function useMessageField() {
	const { form, focusInvalid } = useFocusInvalid();
	const [text, setText] = useState("");
	const [submitted, setSubmitted] = useState(false);
	const parsed = conversationMessageSchema.safeParse(text);
	return {
		form,
		field: {
			value: text,
			onChange: setText,
			maxLength: LOCUM_FIELDS.conversationMessage,
			isRequired: true,
			isInvalid: submitted && !parsed.success,
		},
		/** The text to send, or null after showing what is wrong with it. */
		check: (event: FormEvent) => {
			event.preventDefault();
			setSubmitted(true);
			if (!parsed.success) focusInvalid();
			return parsed.success ? parsed.data : null;
		},
		/** Empties the field once sent, unless the person went on typing meanwhile. */
		reset: () => {
			setText((current) => (current === text ? "" : current));
			setSubmitted(false);
		},
	};
}

/** The field that adds a message. */
export function MessageForm({
	send,
	limit,
	onResult,
	errorText,
	refresh,
}: Reporting & {
	send: (text: string) => Promise<unknown>;
	/** Said past a limit; that of the messages of an hour by default. */
	limit?: string;
}) {
	const t = useTranslations("Locum.messages");
	const sending = useMutation({ mutationFn: send });
	const { form, field, check, reset } = useMessageField();
	const onSubmit = (event: FormEvent) => {
		const text = check(event);
		if (text === null) return;
		sending.mutate(text, {
			onSuccess: () => {
				reset();
				onResult({ tone: "success", text: t("sent") });
				void refresh();
			},
			onError: (error) => {
				onResult({
					tone: "error",
					text: errorCode(error) === "TOO_MANY_REQUESTS" ? (limit ?? t("limit")) : errorText(error),
				});
				// What is printed may be out of date: the other side may have closed it.
				void refresh();
			},
		});
	};
	return (
		<div ref={form}>
			<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
				<TextAreaField
					{...field}
					label={t("message")}
					description={t("messageHint", { max: LOCUM_FIELDS.conversationMessage })}
					rows={5}
					errorMessage={t("messageInvalid", { max: LOCUM_FIELDS.conversationMessage })}
				/>
				<div>
					<Button
						intent="stamp"
						type="submit"
						isPending={sending.isPending}
						pendingLabel={t("sending")}
					>
						{t("send")}
					</Button>
				</div>
			</Form>
		</div>
	);
}

/** The messages, latest first, with those that arrive while the page is open said aloud. */
export function MessageThread<Message extends PrintedMessage>({
	query,
	messages,
	isTheirs,
	timeZone,
	origin,
	remove,
	...reporting
}: Reporting & {
	query: ComponentProps<typeof PagedList>["query"];
	messages: readonly Message[];
	/** Whether a message comes from the other side. */
	isTheirs: (message: Message) => boolean;
	timeZone: string;
	/** This instance's own address: only its pages are linked from a message. */
	origin: string;
	remove: (messageId: string) => Promise<unknown>;
}) {
	const t = useTranslations("Locum.messages");
	const id = useId();
	const [firstLatest] = useState(messages[0]?.number ?? 0);
	const arrived = messages.filter(
		(message) => message.number > firstLatest && isTheirs(message),
	).length;
	return (
		<section aria-labelledby={id} className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h2 id={id} className="type-title text-ink">
					{t("heading")}
				</h2>
				<p className="text-meta text-ink-muted">{t("order")}</p>
			</div>
			<p role="status" className="sr-only">
				{arrived > 0 ? t("arrived", { count: arrived }) : ""}
			</p>
			<PagedList query={query} label={t("heading")}>
				{messages.length === 0 ? (
					<p className="text-body text-ink">{t("empty")}</p>
				) : (
					<ol className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
						{messages.map((message) => (
							<MessageItem
								key={message.id}
								{...reporting}
								message={message}
								timeZone={timeZone}
								origin={origin}
								remove={remove}
							/>
						))}
					</ol>
				)}
			</PagedList>
		</section>
	);
}

function MessageItem({
	message,
	timeZone,
	origin,
	remove,
	...reporting
}: Reporting & {
	message: PrintedMessage;
	timeZone: string;
	origin: string;
	remove: (messageId: string) => Promise<unknown>;
}) {
	const t = useTranslations("Locum.messages");
	const format = useFormatter();
	const date = format.dateTime(message.at, {
		timeZone,
		day: "numeric",
		month: "long",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
	return (
		<li className="flex flex-col gap-1 py-4">
			<div className="flex flex-wrap items-baseline gap-x-3">
				<span className="font-semibold text-body text-ink">
					{message.mine ? t("you") : (message.author ?? t("gone"))}
				</span>
				<time dateTime={message.at.toISOString()} className="text-meta text-ink-muted tabular">
					{date}
				</time>
			</div>
			{message.text === null ? (
				<p className="text-body text-ink-muted">{t("deleted")}</p>
			) : (
				<p className="max-w-[65ch] whitespace-pre-line break-words text-body text-ink">
					{messageParts(message.text, origin).map((part, index) =>
						part.href ? (
							// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never move.
							<a key={index} href={part.href} className="link break-all">
								{part.text}
							</a>
						) : (
							part.text
						),
					)}
				</p>
			)}
			{message.mine && message.text !== null ? (
				<ConfirmedAction
					{...reporting}
					run={() => remove(message.id)}
					done={t("deletedNow")}
					intent="quiet"
					className="-mx-3 w-fit"
					aria-label={t("deleteLabel", { date })}
					label={t("delete")}
					title={t("deleteDialog.title")}
					body={t("deleteDialog.body")}
					confirm={t("deleteDialog.confirm")}
				/>
			) : null}
		</li>
	);
}

/** A button whose action is asked again in a dialog, then told next to the form. */
export function ConfirmedAction({
	run,
	done,
	label,
	title,
	body,
	confirm,
	keep,
	onResult,
	errorText,
	refresh,
	...button
}: Reporting &
	Pick<ComponentProps<typeof Button>, "intent" | "className" | "aria-label"> & {
		run: () => Promise<unknown>;
		/** Said once it is done. */
		done: string;
		label: string;
		title: string;
		body: string;
		confirm: string;
		/** The way out; "Keep" by default. */
		keep?: string;
	}) {
	const tCommon = useTranslations("Agenda.common");
	const action = useMutation({ mutationFn: run });
	return (
		<DialogTrigger>
			<Button {...button} isPending={action.isPending}>
				{label}
			</Button>
			<Dialog role="alertdialog" title={title} closeLabel={tCommon("close")}>
				{({ close }) => (
					<div className="flex flex-col gap-4">
						<p className="text-body text-ink">{body}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								intent="ink"
								onPress={() => {
									close();
									action.mutate(undefined, {
										onSuccess: () => {
											onResult({ tone: "success", text: done });
											void refresh();
										},
										onError: (error) => onResult({ tone: "error", text: errorText(error) }),
									});
								}}
							>
								{confirm}
							</Button>
							<Button intent="ink" onPress={close}>
								{keep ?? tCommon("keep")}
							</Button>
						</div>
					</div>
				)}
			</Dialog>
		</DialogTrigger>
	);
}

/** The administrators do not see the messages: the person writes what they need to know. */
export function ReportConversation({
	report,
	onResult,
	errorText,
}: Pick<Reporting, "onResult" | "errorText"> & { report: (text: string) => Promise<unknown> }) {
	const t = useTranslations("Locum.messages");
	const tCommon = useTranslations("Agenda.common");
	const reporting = useMutation({ mutationFn: report });
	const { form, field, check, reset } = useMessageField();
	const [isOpen, setOpen] = useState(false);
	const onSubmit = (event: FormEvent) => {
		const text = check(event);
		if (text === null) return;
		reporting.mutate(text, {
			onSuccess: () => {
				reset();
				onResult({ tone: "success", text: t("reported") });
			},
			onError: (error) => onResult({ tone: "error", text: errorText(error) }),
			onSettled: () => setOpen(false),
		});
	};
	return (
		<>
			<Button intent="quiet" onPress={() => setOpen(true)}>
				{t("report")}
			</Button>
			<Dialog
				title={t("reportDialog.title")}
				closeLabel={tCommon("close")}
				isOpen={isOpen}
				onOpenChange={setOpen}
			>
				<div ref={form}>
					<Form onSubmit={onSubmit} validationBehavior="aria" className="gap-4">
						<p className="text-body text-ink">{t("reportDialog.body")}</p>
						<TextAreaField
							{...field}
							label={t("reportDialog.message")}
							description={t("reportDialog.hint")}
							rows={5}
							errorMessage={t("messageInvalid", { max: LOCUM_FIELDS.conversationMessage })}
						/>
						<div>
							<Button intent="ink" type="submit" isPending={reporting.isPending}>
								{t("reportDialog.confirm")}
							</Button>
						</div>
					</Form>
				</div>
			</Dialog>
		</>
	);
}

/** A line of a list of conversations. */
export interface ConversationRow {
	id: string;
	href: ComponentProps<typeof Link>["href"];
	/** Null once the other side has left. */
	name: string | null;
	/** What the other side does and where, when the list says so. */
	detail?: string;
	unread: number;
	badges: ReactNode;
	lastAt: Date;
	timeZone: string;
}

/** Who each conversation is with, where it stands and when it last moved; never its words. */
export function ConversationRows({ rows }: { rows: readonly ConversationRow[] }) {
	const t = useTranslations("Locum.messages");
	const format = useFormatter();
	return (
		<ul className="flex flex-col divide-y divide-rule-soft border-y border-rule-soft">
			{rows.map((row) => (
				<li
					key={row.id}
					className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2"
				>
					<div className="flex min-w-0 flex-col">
						<div className="flex min-w-0 flex-wrap items-center gap-x-3">
							<Link href={row.href} className="link inline-flex min-h-11 items-center">
								{row.name ?? t("gone")}
							</Link>
							{row.unread > 0 ? <Badge>{t("unread", { count: row.unread })}</Badge> : null}
							{row.badges}
						</div>
						{row.detail ? <p className="text-meta text-ink-muted">{row.detail}</p> : null}
					</div>
					<span className="text-meta text-ink-muted">
						{t("last", {
							date: format.dateTime(row.lastAt, {
								timeZone: row.timeZone,
								day: "numeric",
								month: "long",
								hour: "2-digit",
								minute: "2-digit",
							}),
						})}
					</span>
				</li>
			))}
		</ul>
	);
}

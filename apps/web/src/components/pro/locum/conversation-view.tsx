"use client";

import { Button, Dialog, DialogTrigger, Form, Notice, TextAreaField } from "@apercura/ui";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { conversationMessageSchema, LOCUM_FIELDS } from "~/lib/locum-schema";
import { messageParts } from "~/lib/message-links";
import { useTRPC } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus, errorCode } from "../agenda/agenda-shared";
import { PagedList, type Result, useLocumError } from "./locum-shared";
import { useFocusInvalid } from "./use-focus-invalid";

type Conversation = inferRouterOutputs<AppRouter>["locum"]["messages"]["get"];
type Message = Conversation["messages"][number];

/** New messages are asked for this often while the page is in front, never behind. */
const REFRESH_MS = 15_000;

const onVisibility = (changed: () => void) => {
	document.addEventListener("visibilitychange", changed);
	return () => document.removeEventListener("visibilitychange", changed);
};
/** Whether someone can be looking: a message loaded in a tab behind has not been read. */
const useVisible = () =>
	useSyncExternalStore(
		onVisibility,
		() => document.visibilityState === "visible",
		() => false,
	);

/** The messages of a practice and a locum, latest first under the field that adds one. */
export function ConversationView({
	initial,
	origin,
}: {
	initial: Conversation;
	/** This instance's own address: only its pages are linked from a message. */
	origin: string;
}) {
	const t = useTranslations("Locum.messages");
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [result, setResult] = useState<Result>(null);
	const query = useInfiniteQuery(
		trpc.locum.messages.get.infiniteQueryOptions(
			{ conversationId: initial.id },
			{
				getNextPageParam: (page) => page.nextCursor ?? undefined,
				initialData: { pages: [initial], pageParams: [null] },
				staleTime: 0,
				refetchInterval: REFRESH_MS,
			},
		),
	);
	const conversation = query.data.pages[0] ?? initial;
	const messages = query.data.pages.flatMap((page) => page.messages);
	const latest = messages[0]?.number ?? 0;

	const visible = useVisible();
	const { mutate: markRead } = useMutation(
		trpc.locum.messages.read.mutationOptions({
			onSuccess: () => {
				for (const queryKey of [
					trpc.notifications.unread.queryKey(),
					trpc.notifications.list.pathKey(),
					trpc.locum.messages.mine.pathKey(),
					trpc.locum.messages.ofPractice.pathKey(),
				]) {
					void queryClient.invalidateQueries({ queryKey });
				}
			},
		}),
	);
	const told = useRef(initial.readUpTo);
	useEffect(() => {
		if (!visible || latest <= told.current) return;
		told.current = latest;
		markRead({ conversationId: initial.id, upTo: latest });
	}, [visible, latest, initial.id, markRead]);

	const [firstLatest] = useState(latest);
	const arrived = messages.filter(
		(message) => message.number > firstLatest && message.side !== conversation.side,
	).length;

	const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.locum.messages.pathKey() });

	return (
		<div className="flex max-w-3xl flex-col gap-10">
			<section aria-label={t("writeLabel")} className="flex flex-col gap-4">
				<Notice role="none" title={t("noPatientData")} />
				{conversation.state === "open" ? (
					<MessageForm conversationId={conversation.id} onResult={setResult} refresh={refresh} />
				) : (
					<div className="flex max-w-[65ch] flex-col gap-1 text-body text-ink">
						<p>
							{conversation.state === "left"
								? t("left")
								: t(conversation.closedBy === conversation.side ? "closedByYou" : "closedByOther")}
						</p>
						{conversation.state === "closed" ? <p>{t("reopens")}</p> : null}
					</div>
				)}
				<ActionStatus result={result} />
			</section>

			<section aria-labelledby="locum-conversation" className="flex flex-col gap-4">
				<div className="flex flex-col gap-1">
					<h2 id="locum-conversation" className="type-title text-ink">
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
									message={message}
									timeZone={conversation.timeZone}
									origin={origin}
									onResult={setResult}
									refresh={refresh}
								/>
							))}
						</ol>
					)}
				</PagedList>
			</section>

			<div className="flex flex-wrap gap-3">
				{conversation.state === "open" ? (
					<CloseConversation
						conversationId={conversation.id}
						onResult={setResult}
						refresh={refresh}
					/>
				) : null}
				<ReportConversation conversationId={conversation.id} onResult={setResult} />
			</div>
		</div>
	);
}

interface Answered {
	onResult: (result: Result) => void;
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

function MessageForm({ conversationId, onResult, refresh }: Answered & { conversationId: string }) {
	const t = useTranslations("Locum.messages");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const send = useMutation(trpc.locum.messages.send.mutationOptions());
	const { form, field, check, reset } = useMessageField();
	const onSubmit = (event: FormEvent) => {
		const text = check(event);
		if (text === null) return;
		send.mutate(
			{ conversationId, text },
			{
				onSuccess: () => {
					reset();
					onResult({ tone: "success", text: t("sent") });
					void refresh();
				},
				onError: (error) => {
					onResult({
						tone: "error",
						text: errorCode(error) === "TOO_MANY_REQUESTS" ? t("limit") : errorText(error),
					});
					// What is printed may be out of date: the other side may have closed it.
					void refresh();
				},
			},
		);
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
						isPending={send.isPending}
						pendingLabel={t("sending")}
					>
						{t("send")}
					</Button>
				</div>
			</Form>
		</div>
	);
}

function MessageItem({
	message,
	timeZone,
	origin,
	onResult,
	refresh,
}: Answered & { message: Message; timeZone: string; origin: string }) {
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
				<DeleteMessage messageId={message.id} date={date} onResult={onResult} refresh={refresh} />
			) : null}
		</li>
	);
}

function DeleteMessage({
	messageId,
	date,
	onResult,
	refresh,
}: Answered & { messageId: string; date: string }) {
	const t = useTranslations("Locum.messages");
	const tCommon = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const remove = useMutation(trpc.locum.messages.remove.mutationOptions());
	return (
		<DialogTrigger>
			<Button
				intent="quiet"
				className="-mx-3 w-fit"
				aria-label={t("deleteLabel", { date })}
				isPending={remove.isPending}
			>
				{t("delete")}
			</Button>
			<Dialog role="alertdialog" title={t("deleteDialog.title")} closeLabel={tCommon("close")}>
				{({ close }) => (
					<div className="flex flex-col gap-4">
						<p className="text-body text-ink">{t("deleteDialog.body")}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								intent="ink"
								onPress={() => {
									close();
									remove.mutate(
										{ messageId },
										{
											onSuccess: () => {
												onResult({ tone: "success", text: t("deletedNow") });
												void refresh();
											},
											onError: (error) => onResult({ tone: "error", text: errorText(error) }),
										},
									);
								}}
							>
								{t("deleteDialog.confirm")}
							</Button>
							<Button intent="ink" onPress={close}>
								{tCommon("keep")}
							</Button>
						</div>
					</div>
				)}
			</Dialog>
		</DialogTrigger>
	);
}

function CloseConversation({
	conversationId,
	onResult,
	refresh,
}: Answered & { conversationId: string }) {
	const t = useTranslations("Locum.messages");
	const tCommon = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const end = useMutation(trpc.locum.messages.close.mutationOptions());
	return (
		<DialogTrigger>
			<Button intent="ink" isPending={end.isPending}>
				{t("close")}
			</Button>
			<Dialog role="alertdialog" title={t("closeDialog.title")} closeLabel={tCommon("close")}>
				{({ close }) => (
					<div className="flex flex-col gap-4">
						<p className="text-body text-ink">{t("closeDialog.body")}</p>
						<div className="flex flex-wrap gap-3">
							<Button
								intent="ink"
								onPress={() => {
									close();
									end.mutate(
										{ conversationId },
										{
											onSuccess: () => {
												onResult({ tone: "success", text: t("closedNow") });
												void refresh();
											},
											onError: (error) => onResult({ tone: "error", text: errorText(error) }),
										},
									);
								}}
							>
								{t("closeDialog.confirm")}
							</Button>
							<Button intent="ink" onPress={close}>
								{t("closeDialog.keep")}
							</Button>
						</div>
					</div>
				)}
			</Dialog>
		</DialogTrigger>
	);
}

/** The administrators do not see the messages: the person writes what they need to know. */
function ReportConversation({
	conversationId,
	onResult,
}: {
	conversationId: string;
	onResult: (result: Result) => void;
}) {
	const t = useTranslations("Locum.messages");
	const tCommon = useTranslations("Agenda.common");
	const errorText = useLocumError();
	const trpc = useTRPC();
	const report = useMutation(trpc.locum.messages.report.mutationOptions());
	const { form, field, check, reset } = useMessageField();
	const [isOpen, setOpen] = useState(false);
	const onSubmit = (event: FormEvent) => {
		const text = check(event);
		if (text === null) return;
		report.mutate(
			{ conversationId, text },
			{
				onSuccess: () => {
					reset();
					onResult({ tone: "success", text: t("reported") });
				},
				onError: (error) => onResult({ tone: "error", text: errorText(error) }),
				onSettled: () => setOpen(false),
			},
		);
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
							<Button intent="ink" type="submit" isPending={report.isPending}>
								{t("reportDialog.confirm")}
							</Button>
						</div>
					</Form>
				</div>
			</Dialog>
		</>
	);
}

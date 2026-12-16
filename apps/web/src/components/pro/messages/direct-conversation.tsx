"use client";

import { Button } from "@apercura/ui";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useTRPC, useTRPCClient } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import { type Result, useSettledAlerts } from "../locum/locum-shared";
import {
	ConfirmedAction,
	MESSAGES_REFRESH_MS,
	MessageForm,
	MessageThread,
	ReportConversation,
} from "./conversation-parts";
import { useMessagingError } from "./messages-shared";
import { PatientDataNotice } from "./patient-data-notice";

type Conversation = inferRouterOutputs<AppRouter>["messaging"]["get"];

/** The messages of two colleagues, and what the reader may do where they stand. */
export function DirectConversation({
	initial,
	origin,
}: {
	initial: Conversation;
	/** This instance's own address: only its pages are linked from a message. */
	origin: string;
}) {
	const t = useTranslations("Messaging.conversation");
	const tParts = useTranslations("Locum.messages");
	const errorText = useMessagingError();
	const trpc = useTRPC();
	const api = useTRPCClient().messaging;
	const queryClient = useQueryClient();
	const [result, setResult] = useState<Result>(null);
	const query = useInfiniteQuery(
		trpc.messaging.get.infiniteQueryOptions(
			{ conversationId: initial.id },
			{
				getNextPageParam: (page) => page.nextCursor ?? undefined,
				initialData: { pages: [initial], pageParams: [null] },
				staleTime: 0,
				refetchInterval: MESSAGES_REFRESH_MS,
			},
		),
	);
	const conversation = query.data.pages[0] ?? initial;
	const { state } = conversation;
	const messages = query.data.pages.flatMap((page) => page.messages);
	const latest = messages[0]?.number ?? 0;
	const conversationId = initial.id;
	const name = conversation.other?.name ?? tParts("gone");

	// The state too: an accepted request has its own alert, and no new message.
	useSettledAlerts(latest > 0 ? `${state}:${latest}` : null, async () => {
		await api.read.mutate({ conversationId, upTo: latest });
		await queryClient.invalidateQueries({ queryKey: trpc.messaging.inbox.pathKey() });
	});

	const reporting = {
		onResult: setResult,
		errorText,
		refresh: () => queryClient.invalidateQueries({ queryKey: trpc.messaging.pathKey() }),
	};
	const desk = useRef<HTMLElement>(null);
	const step = useMutation({
		mutationFn: (action: "accept" | "decline" | "unblock") =>
			api[action].mutate({ conversationId }),
		onSuccess: (_, action) => {
			setResult({ tone: "success", text: t(`done.${action}`, { name }) });
			// The button pressed goes: the reader is left where the next step is.
			desk.current?.focus();
		},
		onError: (error) => setResult({ tone: "error", text: errorText(error) }),
		onSettled: reporting.refresh,
	});
	const button = (action: "accept" | "decline" | "unblock", intent: "stamp" | "ink") => (
		<Button
			intent={intent}
			isPending={step.isPending && step.variables === action}
			isDisabled={step.isPending && step.variables !== action}
			onPress={() => step.mutate(action)}
		>
			{t(`actions.${action}`)}
		</Button>
	);

	const writes = state === "open" || state === "request";
	const write = (
		<section
			ref={desk}
			tabIndex={-1}
			aria-label={tParts("writeLabel")}
			className="flex flex-col gap-4 outline-none"
		>
			{state === "open" ? null : (
				<p className="max-w-[65ch] text-body text-ink">{t(`state.${state}`, { name })}</p>
			)}
			{state === "request" ? (
				<div className="flex flex-wrap gap-3">
					{button("accept", "stamp")}
					{button("decline", "ink")}
				</div>
			) : state === "declined" ? (
				<div>{button("accept", "ink")}</div>
			) : state === "blocked" ? (
				<div>{button("unblock", "ink")}</div>
			) : null}
			{writes ? (
				<>
					<PatientDataNotice />
					<MessageForm {...reporting} send={(text) => api.send.mutate({ conversationId, text })} />
				</>
			) : null}
			<ActionStatus result={result} />
		</section>
	);
	const thread = (
		<MessageThread
			{...reporting}
			query={query}
			messages={messages}
			isTheirs={(message) => !message.mine}
			timeZone={conversation.timeZone}
			origin={origin}
			remove={(messageId) => api.remove.mutate({ messageId })}
		/>
	);

	return (
		<div className="flex max-w-3xl flex-col gap-10">
			{/* A request is read before it is answered. */}
			{state === "request" ? (
				<>
					{thread}
					{write}
				</>
			) : (
				<>
					{write}
					{thread}
				</>
			)}
			<div className="flex flex-wrap gap-3">
				{state === "blocked" || state === "left" ? null : (
					<ConfirmedAction
						{...reporting}
						run={() => api.block.mutate({ conversationId })}
						done={t("done.block", { name })}
						intent="ink"
						label={t("actions.block")}
						title={t("blockDialog.title", { name })}
						body={t("blockDialog.body")}
						confirm={t("blockDialog.confirm")}
						keep={t("blockDialog.keep")}
					/>
				)}
				<ReportConversation
					{...reporting}
					report={(text) => api.report.mutate({ conversationId, text })}
				/>
			</div>
		</div>
	);
}

"use client";

import { Notice } from "@apercura/ui";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useTRPC, useTRPCClient } from "~/trpc/client";
import type { AppRouter } from "~/trpc/routers/_app";
import { ActionStatus } from "../agenda/agenda-shared";
import {
	ConfirmedAction,
	MESSAGES_REFRESH_MS,
	MessageForm,
	MessageThread,
	ReportConversation,
} from "../messages/conversation-parts";
import { type Result, useLocumError, useVisible } from "./locum-shared";

type Conversation = inferRouterOutputs<AppRouter>["locum"]["messages"]["get"];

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
	const api = useTRPCClient().locum.messages;
	const queryClient = useQueryClient();
	const [result, setResult] = useState<Result>(null);
	const query = useInfiniteQuery(
		trpc.locum.messages.get.infiniteQueryOptions(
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

	const reporting = {
		onResult: setResult,
		errorText: useLocumError(),
		refresh: () => queryClient.invalidateQueries({ queryKey: trpc.locum.messages.pathKey() }),
	};
	const conversationId = initial.id;

	return (
		<div className="flex max-w-3xl flex-col gap-10">
			<section aria-label={t("writeLabel")} className="flex flex-col gap-4">
				<Notice role="none" title={t("noPatientData")} />
				{conversation.state === "open" ? (
					<MessageForm {...reporting} send={(text) => api.send.mutate({ conversationId, text })} />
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

			<MessageThread
				{...reporting}
				query={query}
				messages={messages}
				isTheirs={(message) => message.side !== conversation.side}
				timeZone={conversation.timeZone}
				origin={origin}
				remove={(messageId) => api.remove.mutate({ messageId })}
			/>

			<div className="flex flex-wrap gap-3">
				{conversation.state === "open" ? (
					<ConfirmedAction
						{...reporting}
						run={() => api.close.mutate({ conversationId })}
						done={t("closedNow")}
						intent="ink"
						label={t("close")}
						title={t("closeDialog.title")}
						body={t("closeDialog.body")}
						confirm={t("closeDialog.confirm")}
						keep={t("closeDialog.keep")}
					/>
				) : null}
				<ReportConversation
					{...reporting}
					report={(text) => api.report.mutate({ conversationId, text })}
				/>
			</div>
		</div>
	);
}
